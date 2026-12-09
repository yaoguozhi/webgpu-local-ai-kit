import { proxy, wrap, type Remote } from 'comlink';
import {
  ModelType,
  prebuiltAppConfig,
  WebWorkerMLCEngine,
  type AppConfig,
  type InitProgressReport,
  type ModelRecord,
} from '@mlc-ai/web-llm';
import type { AIWorkerApi } from './workers/ai.worker';
import type {
  EmbeddingInitConfig,
  EmbeddingInitResult,
  GenerationMetrics,
  ModelDownloadProgress,
  RagDocumentInput,
  RagIndexStats,
  RagSearchHit,
  SearchMode,
  WebLLMMirrorOptions,
} from './types';

function toModelScopeMlcUrl(hfUrl: string, baseHost = 'https://www.modelscope.cn'): string {
  const cleanBase = baseHost.trim().replace(/\/+$/, '');
  const match = hfUrl.match(/^https:\/\/huggingface\.co\/([^/]+\/[^/]+?)(?:\/resolve\/[^/]+)?\/?$/);
  if (!match) {
    return hfUrl.replace(/^https:\/\/huggingface\.co/, cleanBase);
  }
  // WebLLM's cleanModelUrl() preserves any URL matching /.+\/resolve\/.+\//
  return `${cleanBase}/models/${match[1]}/resolve/master/`;
}

function rewriteModelMirror(
  baseConfig: AppConfig,
  mirror: WebLLMMirrorOptions,
  wasmProxyPrefix: string | null
): AppConfig {
  return {
    ...baseConfig,
    model_list: baseConfig.model_list.map((record) => {
      let modelUrl = record.model;
      if (mirror.preset === 'modelscope') {
        modelUrl = toModelScopeMlcUrl(record.model, 'https://www.modelscope.cn');
      } else if (mirror.preset === 'hf-mirror') {
        modelUrl = record.model.replace(/^https:\/\/huggingface\.co/, 'https://hf-mirror.com');
      } else if (mirror.preset === 'custom') {
        const cleanCustom = (mirror.customHost ?? '').trim().replace(/\/+$/, '');
        if (cleanCustom.includes('modelscope.cn')) {
          modelUrl = toModelScopeMlcUrl(record.model, cleanCustom);
        } else if (cleanCustom && cleanCustom !== 'https://huggingface.co') {
          modelUrl = record.model.replace(/^https:\/\/huggingface\.co/, cleanCustom);
        }
      }

      let modelLib = record.model_lib;
      if (wasmProxyPrefix && modelLib.startsWith('https://raw.githubusercontent.com/')) {
        modelLib = `${wasmProxyPrefix}${modelLib}`;
      }

      return {
        ...record,
        model: modelUrl,
        model_lib: modelLib,
      };
    }),
  };
}

export function getLightweightWebLLMModels(): ModelRecord[] {
  const preferredOrder = [
    'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    'SmolLM2-360M-Instruct-q4f16_1-MLC',
  ];

  const smallModels = prebuiltAppConfig.model_list.filter(
    (m) =>
      (m.vram_required_MB ?? 9999) <= 2600 &&
      m.model_type !== ModelType.embedding &&
      m.model_type !== ModelType.VLM &&
      !/embed/i.test(m.model_id)
  );

  return smallModels.sort((a, b) => {
    const idxA = preferredOrder.indexOf(a.model_id);
    const idxB = preferredOrder.indexOf(b.model_id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return (a.vram_required_MB ?? 9999) - (b.vram_required_MB ?? 9999);
  });
}

export class LocalAIClient {
  private aiWorker: Worker;
  private aiProxy: Remote<AIWorkerApi>;
  private llmWorker: Worker;
  private llmEngine: WebWorkerMLCEngine;
  private loadedLlmModelId: string | null = null;

  constructor() {
    this.aiWorker = new Worker(new URL('./workers/ai.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.aiProxy = wrap<AIWorkerApi>(this.aiWorker);

    this.llmWorker = new Worker(new URL('./workers/llm.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.llmEngine = new WebWorkerMLCEngine(this.llmWorker);
  }

  async initEmbedding(
    config: EmbeddingInitConfig,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<EmbeddingInitResult> {
    return this.aiProxy.initEmbedding(
      config,
      onProgress ? proxy(onProgress) : undefined
    );
  }

  async indexDocuments(docs: RagDocumentInput[]): Promise<RagIndexStats> {
    return this.aiProxy.indexDocuments(docs);
  }

  async searchIndex(
    query: string,
    mode: SearchMode,
    limit = 5
  ): Promise<{ hits: RagSearchHit[]; searchMs: number }> {
    return this.aiProxy.searchIndex(query, mode, limit);
  }

  async getRagStats(): Promise<RagIndexStats> {
    return this.aiProxy.getStats();
  }

  async clearRagIndex(): Promise<RagIndexStats> {
    return this.aiProxy.clearIndex();
  }

  async disposeEmbedding(): Promise<void> {
    await this.aiProxy.disposeEmbedding();
  }

  async initLocalLLM(
    modelId: string,
    mirror: WebLLMMirrorOptions,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<void> {
    this.llmEngine.setInitProgressCallback((report: InitProgressReport) => {
      onProgress?.({
        source: 'llm',
        status: report.progress >= 1 ? 'ready' : 'progress',
        progress: Math.round(report.progress * 100),
        text: report.text,
      });
    });

    // In domestic network mode (modelscope), raw.githubusercontent.com for the ~5MB TVM
    // WebGPU WASM runtime can be slow or flaky, so try CORS-enabled GitHub mirrors first
    // and automatically fall back to direct raw.githubusercontent.com.
    const wasmProxies: Array<string | null> =
      mirror.preset === 'modelscope' || mirror.preset === 'hf-mirror'
        ? ['https://ghfast.top/', 'https://gh-proxy.com/', null]
        : [null, 'https://ghfast.top/'];

    const errors: string[] = [];
    for (const wasmProxy of wasmProxies) {
      try {
        this.llmEngine.setAppConfig(
          rewriteModelMirror(prebuiltAppConfig, mirror, wasmProxy)
        );
        await this.llmEngine.reload(modelId);
        this.loadedLlmModelId = modelId;
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const label = wasmProxy ?? 'direct-github';
        console.warn(`[LocalAIClient] WebLLM 加载失败 (${label}):`, err);
        errors.push(`[${label}] ${msg}`);
        // Only retry next WASM mirror if failure looks network/fetch/wasm related
        if (!/fetch|network|wasm|failed to load|timeout|cors/i.test(msg)) {
          break;
        }
      }
    }

    throw new Error(`WebLLM 模型加载失败（源 ${mirror.preset}）：${errors.join(' | ')}`);
  }

  getLoadedLlmModelId(): string | null {
    return this.loadedLlmModelId;
  }

  async streamLocalChat(params: {
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    onDelta: (fullText: string) => void;
    signal?: AbortSignal;
  }): Promise<GenerationMetrics> {
    if (!this.loadedLlmModelId) {
      throw new Error('本地 WebLLM 模型尚未加载。');
    }

    const { messages, onDelta, signal } = params;
    const startedAt = performance.now();
    let ttftMs: number | null = null;
    let fullText = '';

    const onAbort = () => {
      this.llmEngine.interruptGenerate();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const stream = await this.llmEngine.chat.completions.create({
        messages,
        stream: true,
        temperature: 0.4,
        max_tokens: 1024,
      });

      for await (const chunk of stream) {
        if (signal?.aborted) break;
        const delta = chunk.choices[0]?.delta?.content ?? '';
        if (delta) {
          if (ttftMs === null) {
            ttftMs = Math.round(performance.now() - startedAt);
          }
          fullText += delta;
          onDelta(fullText);
        }
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }

    const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
    const approxTokens = Math.max(1, Math.round(fullText.length / 2.2));
    const decodeSeconds = Math.max(0.05, (totalMs - (ttftMs ?? 0)) / 1000);

    return {
      target: 'local-webgpu',
      model: this.loadedLlmModelId,
      ttftMs,
      totalMs,
      outputChars: fullText.length,
      tokensPerSec: Number((approxTokens / decodeSeconds).toFixed(1)),
    };
  }

  async unloadLocalLLM(): Promise<void> {
    await this.llmEngine.unload();
    this.loadedLlmModelId = null;
  }

  dispose(): void {
    this.aiWorker.terminate();
    this.llmWorker.terminate();
  }
}
