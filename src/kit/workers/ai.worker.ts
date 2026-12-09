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
  RetrievalCase,
  RetrievalComparison,
  SearchMode,
} from '../types';

const IDB_NAME = 'webgpu-local-ai-kit';
const IDB_STORE = 'orama-snapshots';
const LEGACY_KEYS = ['rag-default', 'rag-bilingual-v2'];

interface StoredSnapshot {
  modelKey: string;
  dimension: number;
  docIds: string[];
  chunkCount: number;
  raw: RawData;
}

let extractor: FeatureExtractionPipeline | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let activeDimension: number | null = null;
let db: AnyOrama | null = null;
let activeModelKey: string | null = null;
let indexedDocIds = new Set<string>();
let indexedChunkCount = 0;
let lastEmbedMs: number | null = null;

function detachIndex(): void {
  activeModelKey = null;
  db = null;
  activeDimension = null;
  indexedDocIds.clear();
  indexedChunkCount = 0;
  lastEmbedMs = null;
}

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
  if (!db || activeDimension === null || !activeModelKey) return;
  try {
    const raw = save(db);
    const payload: StoredSnapshot = {
      modelKey: activeModelKey,
      dimension: activeDimension,
      docIds: Array.from(indexedDocIds),
      chunkCount: indexedChunkCount,
      raw,
    };
    const idb = await openSnapshotDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, payload.modelKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    idb.close();
  } catch {
    // Non-fatal if IndexedDB is blocked
  }
}

async function readSnapshot(key: string): Promise<{ snapshot?: StoredSnapshot; legacy: boolean }> {
  try {
    const idb = await openSnapshotDb();
    const result = await new Promise<{ snapshot?: StoredSnapshot; legacy: boolean }>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE);
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      const legacyKeys = LEGACY_KEYS.map(old => store.getKey(old));
      tx.oncomplete = () => resolve({ snapshot: req.result, legacy: legacyKeys.some(k => k.result !== undefined) });
      tx.onabort = () => reject(tx.error);
    });
    idb.close();
    return result;
  } catch {
    return { legacy: false };
  }
}

async function clearSnapshot(): Promise<void> {
  if (!activeModelKey) return;
  const key = activeModelKey;
  try {
    const idb = await openSnapshotDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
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
    progress: info.status === 'done' ? 100 : undefined,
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
    env.useBrowserCache = typeof caches !== 'undefined';
    const host = config.remoteHost.trim().replace(/\/+$/, '');
    env.remoteHost = `${host}/`;
    env.remotePathTemplate = config.remotePathTemplate ?? '{model}/resolve/{revision}/';
    const revision = config.revision ?? 'main';
    const modelPath = env.remotePathTemplate.replace('{model}', config.modelId)
      .replace('{revision}', encodeURIComponent(revision));
    if (extractor) {
      await extractor.dispose().catch(() => undefined);
      extractor = null;
    }
    let modelBase: string;
    try {
      modelBase = new URL(modelPath, env.remoteHost).href;
    } catch {
      detachIndex();
      throw new Error('模型源地址无效，请填写完整的 URL。');
    }
    const modelKey = JSON.stringify(['rag-v3', config.modelId, revision, modelBase]);
    if (activeModelKey !== modelKey) detachIndex();
    const cachedFiles = new Set<string>();
    if (env.useBrowserCache) {
      try {
        const cache = await caches.open('transformers-cache');
        for (const request of await cache.keys()) cachedFiles.add(request.url);
      } catch { /* Storage may be restricted. Model loading can still proceed. */ }
    }

    // Load the ONNX Runtime wasm/jsep runtime from our own origin (public/ort/)
    // instead of the default cdn.jsdelivr.net, which is often blocked in CN.
    const onnxWasm = env.backends.onnx.wasm;
    if (onnxWasm) {
      onnxWasm.wasmPaths = new URL('/ort/', self.location.origin).href;
    }

    const candidates: Array<'webgpu' | 'wasm'> =
      config.device === 'auto' ? ['webgpu', 'wasm'] : [config.device];

    const errors: string[] = [];
    let dimension = 0;
    for (const candidate of candidates) {
      const pending = new Set<string>();
      let phase = `初始化 ${candidate.toUpperCase()}`;
      let attemptActive = true;
      onProgress?.({ source: 'embedding', status: 'backend', text: phase });
      try {
        const loaded = await pipeline('feature-extraction', config.modelId, {
          device: candidate,
          revision,
          progress_callback: onProgress
            ? (info: ProgressInfo) => {
                if (!attemptActive || info.status === 'ready') return;
                const file = info.file;
                if (info.status === 'initiate') pending.add(file);
                const hit = cachedFiles.has(new URL(file, modelBase).href);
                if (info.status === 'done') {
                  pending.delete(file);
                }
                phase = pending.size ? `读取模型文件（${[...pending].join('、')}）` : `初始化 ${candidate.toUpperCase()} 后端`;
                const progress = normalizeProgress(info);
                onProgress({
                  ...progress,
                  text: info.status === 'done' ? phase : `${hit ? '读取缓存' : '下载模型文件'} · ${candidate.toUpperCase()}`,
                });
              }
            : undefined,
        });
        extractor = loaded;
        phase = '首次向量计算';
        onProgress?.({ source: 'embedding', status: 'warmup', text: phase, progress: 100 });
        const [probeVec] = await embedTexts(['warmup']);
        dimension = probeVec.length;
        activeDevice = candidate;
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[ai.worker] ${candidate} 加载失败:`, err);
        errors.push(`[${candidate} / ${phase}] ${msg}`);
        await extractor?.dispose().catch(() => undefined);
        extractor = null;
      } finally {
        attemptActive = false;
      }
    }

    if (!extractor) {
      throw new Error(
        `Embedding 模型加载失败（模型源 ${env.remoteHost}）：${errors.join(' | ')}`
      );
    }

    const { snapshot: restored, legacy } = await readSnapshot(modelKey);
    let indexNotice: string | undefined;
    if (restored?.modelKey === modelKey && restored.dimension === dimension) {
      const fresh = createOramaInstance(dimension);
      try {
        load(fresh, restored.raw);
        indexedDocIds = new Set(restored.docIds);
        indexedChunkCount = restored.chunkCount;
        db = fresh;
        activeDimension = dimension;
      } catch {
        db = null;
        indexNotice = '索引快照恢复失败，请重新导入文档。';
      }
    }
    ensureOramaDb(dimension);
    if (indexedChunkCount === 0 && !indexNotice) {
      indexNotice = legacy
        ? '旧版索引未记录模型信息。请为当前模型重新导入文档，旧快照已保留。'
        : '当前模型的索引为空，请导入文档。';
    }
    activeModelKey = modelKey;
    lastEmbedMs = null;
    onProgress?.({ source: 'embedding', status: 'ready', text: '模型已就绪', progress: 100 });

    return {
      modelId: config.modelId,
      activeDevice,
      dimension,
      indexNotice,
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
    return searchChunks(query, mode, limit);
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
    return workerApi.getStats();
  },

  async disposeEmbedding(): Promise<void> {
    if (extractor) {
      await extractor.dispose().catch(() => undefined);
      extractor = null;
    }
  },
};

async function searchChunks(
  query: string,
  mode: SearchMode,
  limit: number,
  prepared?: { vector: number[]; elapsedMs: number }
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

    const queryVec = prepared?.vector ?? (await embedTexts([trimmed]))[0];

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
      searchMs: Math.round(performance.now() - startedAt + (prepared?.elapsedMs ?? 0)),
    };
}

async function compareRetrieval(cases: RetrievalCase[]): Promise<RetrievalComparison[]> {
  if (!extractor) throw new Error('请先加载 Embedding 模型。');
  if (cases.some(item => !indexedDocIds.has(item.expectedDocId))) {
    throw new Error('当前索引缺少评测文档，请先点击「注入示例文档」。');
  }
  const comparisons: RetrievalComparison[] = [];
  for (const item of cases) {
    const runs = [];
    const start = performance.now();
    const [vector] = await embedTexts([item.question.trim()]);
    const prepared = { vector, elapsedMs: performance.now() - start };
    for (const mode of ['fulltext', 'vector', 'hybrid'] as const) {
      const result = await searchChunks(item.question, mode, 3, prepared);
      const matched = result.hits.some(hit =>
        hit.docId === item.expectedDocId && hit.content.includes(item.expectedText)
      );
      runs.push({ mode, ...result, matched });
    }
    comparisons.push({ ...item, runs });
  }
  return comparisons;
}

export type AIWorkerApi = typeof workerApi & { compareRetrieval: typeof compareRetrieval };

// Comlink can dispatch another call while an async model switch or index write is in flight.
let pendingOperation = Promise.resolve();
function sequence<Args extends unknown[], Result>(operation: (...args: Args) => Promise<Result>) {
  return (...args: Args) => {
    const result = pendingOperation.then(() => operation(...args));
    pendingOperation = result.then(() => undefined, () => undefined);
    return result;
  };
}

expose({
  initEmbedding: sequence(workerApi.initEmbedding),
  getStats: sequence(workerApi.getStats),
  indexDocuments: sequence(workerApi.indexDocuments),
  searchIndex: sequence(workerApi.searchIndex),
  compareRetrieval: sequence(compareRetrieval),
  clearIndex: sequence(workerApi.clearIndex),
  disposeEmbedding: sequence(workerApi.disposeEmbedding),
} satisfies AIWorkerApi);
