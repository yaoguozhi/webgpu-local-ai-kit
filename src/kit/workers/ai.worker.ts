import { expose } from 'comlink';
import {
  env,
  pipeline,
  type FeatureExtractionPipeline,
  type ProgressInfo,
} from '@huggingface/transformers';
import {
  count,
  create,
  load,
  save,
  search,
  upsertMultiple,
  type AnyOrama,
  type RawData,
  type Tokenizer,
} from '@orama/orama';
import { chunkMarkdownText } from '../chunker';
import type {
  EmbeddingInitConfig,
  EmbeddingInitResult,
  ModelDownloadProgress,
  RagDocumentInput,
  RagIndexStats,
  RagSearchHit,
  SearchMode,
} from '../types';

const IDB_NAME = 'webgpu-local-ai-kit';
const IDB_STORE = 'orama-snapshots';
const SNAPSHOT_KEY = 'rag-bilingual-v2';

interface StoredSnapshot {
  dimension: number;
  docIds: string[];
  chunkCount: number;
  raw: RawData;
}

let extractor: FeatureExtractionPipeline | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let activeDimension: number | null = null;
let db: AnyOrama | null = null;
let indexedDocIds = new Set<string>();
let indexedChunkCount = 0;
let lastEmbedMs: number | null = null;

function openSnapshotDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(IDB_STORE)) {
        database.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function persistSnapshot(): Promise<void> {
  if (!db || activeDimension === null) return;
  try {
    const raw = save(db);
    const payload: StoredSnapshot = {
      dimension: activeDimension,
      docIds: Array.from(indexedDocIds),
      chunkCount: indexedChunkCount,
      raw,
    };
    const idb = await openSnapshotDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    idb.close();
  } catch {
    // Non-fatal if IndexedDB is blocked
  }
}

async function readSnapshot(): Promise<StoredSnapshot | null> {
  try {
    const idb = await openSnapshotDb();
    const result = await new Promise<StoredSnapshot | undefined>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve(req.result as StoredSnapshot | undefined);
      req.onerror = () => reject(req.error);
    });
    idb.close();
    return result ?? null;
  } catch {
    return null;
  }
}

async function clearSnapshot(): Promise<void> {
  try {
    const idb = await openSnapshotDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    idb.close();
  } catch {
    // Ignore cleanup errors
  }
}

function createBilingualTokenizer(): Tokenizer {
  const segmenter =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
      : null;

  return {
    language: 'mandarin',
    normalizationCache: new Map<string, string>(),
    tokenize(raw: string): string[] {
      if (typeof raw !== 'string' || !raw.trim()) return [];
      const normalized = raw.toLowerCase();
      if (segmenter) {
        const tokens: string[] = [];
        for (const seg of segmenter.segment(normalized)) {
          if (seg.isWordLike) {
            const t = seg.segment.trim();
            if (t) tokens.push(t);
          }
        }
        return tokens;
      }
      return normalized
        .split(/[\s,.!?;:，。！？；：、()（）[\]【】"'“”‘’/\\-]+/)
        .filter(Boolean);
    },
  };
}

function createOramaInstance(dimension: number): AnyOrama {
  return create({
    schema: {
      docId: 'string',
      title: 'string',
      content: 'string',
      chunkIndex: 'number',
      embedding: `vector[${dimension}]`,
    },
    components: {
      tokenizer: createBilingualTokenizer(),
    },
  });
}

function ensureOramaDb(dimension: number): AnyOrama {
  if (!db || activeDimension !== dimension) {
    db = createOramaInstance(dimension);
    activeDimension = dimension;
    indexedDocIds = new Set<string>();
    indexedChunkCount = 0;
  }
  return db;
}

function normalizeProgress(info: ProgressInfo): ModelDownloadProgress {
  if (info.status === 'progress') {
    return {
      source: 'embedding',
      status: info.status,
      file: info.file,
      progress: info.progress,
      loaded: info.loaded,
      total: info.total,
    };
  }
  if (info.status === 'ready') {
    return {
      source: 'embedding',
      status: info.status,
      file: info.model,
      progress: 100,
    };
  }
  return {
    source: 'embedding',
    status: info.status,
    file: info.file,
  };
}

async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!extractor) {
    throw new Error('Embedding 模型尚未初始化，请先加载模型。');
  }
  const output = await extractor(texts, { pooling: 'mean', normalize: true });
  const dims = output.dims;
  const dim = dims[dims.length - 1];
  const data = output.data as Float32Array;
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += 1) {
    vectors.push(Array.from(data.subarray(i * dim, (i + 1) * dim)));
  }
  return vectors;
}

const workerApi = {
  async initEmbedding(
    config: EmbeddingInitConfig,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<EmbeddingInitResult> {
    const startedAt = performance.now();

    env.allowLocalModels = false;
    env.useBrowserCache = true;
    const host = config.remoteHost.trim().replace(/\/+$/, '');
    env.remoteHost = `${host}/`;
    env.remotePathTemplate = config.remotePathTemplate ?? '{model}/resolve/{revision}/';

    // Load the ONNX Runtime wasm/jsep runtime from our own origin (public/ort/)
    // instead of the default cdn.jsdelivr.net, which is often blocked in CN.
    const onnxWasm = env.backends.onnx.wasm;
    if (onnxWasm) {
      onnxWasm.wasmPaths = new URL('/ort/', self.location.origin).href;
    }

    if (extractor) {
      await extractor.dispose().catch(() => undefined);
      extractor = null;
    }

    const candidates: Array<'webgpu' | 'wasm'> =
      config.device === 'auto' ? ['webgpu', 'wasm'] : [config.device];

    const errors: string[] = [];
    for (const candidate of candidates) {
      try {
        const loaded = await pipeline('feature-extraction', config.modelId, {
          device: candidate,
          progress_callback: onProgress
            ? (info: ProgressInfo) => {
                onProgress(normalizeProgress(info));
              }
            : undefined,
        });
        extractor = loaded;
        activeDevice = candidate;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[ai.worker] ${candidate} 加载失败:`, err);
        errors.push(`[${candidate}] ${msg}`);
      }
    }

    if (!extractor) {
      throw new Error(
        `Embedding 模型加载失败（模型源 ${env.remoteHost}）：${errors.join(' | ')}`
      );
    }

    // Warmup pass to confirm exact vector dimension
    const [probeVec] = await embedTexts(['warmup']);
    const dimension = probeVec.length;

    const restored = await readSnapshot();
    if (restored && restored.dimension === dimension) {
      const fresh = createOramaInstance(dimension);
      load(fresh, restored.raw);
      db = fresh;
      activeDimension = dimension;
      indexedDocIds = new Set(restored.docIds);
      indexedChunkCount = restored.chunkCount;
    } else {
      ensureOramaDb(dimension);
    }

    return {
      modelId: config.modelId,
      activeDevice,
      dimension,
      loadTimeMs: Math.round(performance.now() - startedAt),
    };
  },

  async getStats(): Promise<RagIndexStats> {
    return {
      docCount: indexedDocIds.size,
      chunkCount: indexedChunkCount,
      dimension: activeDimension,
      lastEmbedMs,
    };
  },

  async indexDocuments(docs: RagDocumentInput[]): Promise<RagIndexStats> {
    if (!extractor || activeDimension === null) {
      throw new Error('请先初始化 Embedding 模型后再导入文档。');
    }

    const database = ensureOramaDb(activeDimension);
    const allChunks = docs.flatMap((doc, idx) => {
      const docId = doc.id ?? `doc_${Date.now()}_${idx}`;
      indexedDocIds.add(docId);
      return chunkMarkdownText(docId, doc.title, doc.content);
    });

    if (allChunks.length === 0) {
      return {
        docCount: indexedDocIds.size,
        chunkCount: indexedChunkCount,
        dimension: activeDimension,
        lastEmbedMs,
      };
    }

    const embedStart = performance.now();
    const batchSize = 12;
    const records: Array<{
      id: string;
      docId: string;
      title: string;
      content: string;
      chunkIndex: number;
      embedding: number[];
    }> = [];

    for (let i = 0; i < allChunks.length; i += batchSize) {
      const batch = allChunks.slice(i, i + batchSize);
      const vectors = await embedTexts(batch.map((c) => `${c.title}\n${c.content}`));
      batch.forEach((chunk, offset) => {
        records.push({
          ...chunk,
          embedding: vectors[offset],
        });
      });
    }

    lastEmbedMs = Math.round(performance.now() - embedStart);
    await upsertMultiple(database, records);
    indexedChunkCount = await count(database);
    await persistSnapshot();

    return {
      docCount: indexedDocIds.size,
      chunkCount: indexedChunkCount,
      dimension: activeDimension,
      lastEmbedMs,
    };
  },

  async searchIndex(
    query: string,
    mode: SearchMode,
    limit = 5
  ): Promise<{ hits: RagSearchHit[]; searchMs: number }> {
    const trimmed = query.trim();
    if (!trimmed) return { hits: [], searchMs: 0 };

    if (!db) {
      throw new Error('本地索引为空，请先加载模型并写入文档。');
    }

    const startedAt = performance.now();

    if (mode === 'fulltext') {
      const res = await search(db, {
        term: trimmed,
        properties: ['title', 'content'],
        limit,
      });
      return {
        hits: res.hits.map((h) => ({
          id: String(h.id),
          docId: String(h.document.docId),
          title: String(h.document.title),
          content: String(h.document.content),
          chunkIndex: Number(h.document.chunkIndex),
          score: Number(h.score.toFixed(4)),
        })),
        searchMs: Math.round(performance.now() - startedAt),
      };
    }

    if (!extractor) {
      throw new Error('向量检索需要 Embedding 模型已加载（或切换为全文检索模式）。');
    }

    const [queryVec] = await embedTexts([trimmed]);

    const res =
      mode === 'vector'
        ? await search(db, {
            mode: 'vector',
            vector: {
              value: queryVec,
              property: 'embedding',
            },
            similarity: 0.15,
            limit,
          })
        : await search(db, {
            mode: 'hybrid',
            term: trimmed,
            vector: {
              value: queryVec,
              property: 'embedding',
            },
            hybridWeights: {
              text: 0.35,
              vector: 0.65,
            },
            limit,
          });

    return {
      hits: res.hits.map((h) => ({
        id: String(h.id),
        docId: String(h.document.docId),
        title: String(h.document.title),
        content: String(h.document.content),
        chunkIndex: Number(h.document.chunkIndex),
        score: Number(h.score.toFixed(4)),
      })),
      searchMs: Math.round(performance.now() - startedAt),
    };
  },

  async clearIndex(): Promise<RagIndexStats> {
    if (activeDimension !== null) {
      db = createOramaInstance(activeDimension);
    } else {
      db = null;
    }
    indexedDocIds = new Set<string>();
    indexedChunkCount = 0;
    lastEmbedMs = null;
    await clearSnapshot();
    return {
      docCount: 0,
      chunkCount: 0,
      dimension: activeDimension,
      lastEmbedMs: null,
    };
  },

  async disposeEmbedding(): Promise<void> {
    if (extractor) {
      await extractor.dispose().catch(() => undefined);
      extractor = null;
    }
  },
};

export type AIWorkerApi = typeof workerApi;

expose(workerApi);
