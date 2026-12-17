import { proxy, wrap, type Remote } from 'comlink';
import type {
  AppConfig,
  CompletionUsage,
  InitProgressReport,
  WebWorkerMLCEngine,
} from '@mlc-ai/web-llm';
import { LIGHTWEIGHT_WEBLLM_MODELS } from 'virtual:webllm-catalog';
import type { AIWorkerApi } from './workers/ai.worker';
import { resolveMirrorSource } from './mirror';
import { estimateMessagesTokens, estimateTokenCount } from './telemetry';
import type {
  EmbeddingInitConfig,
  EmbeddingInitResult,
  GenerationMetrics,
  ModelDownloadProgress,
  RagDocumentInput,
  RagIndexStats,
  RagSearchHit,
  RetrievalCase,
  RuntimeFootprint,
  SearchMode,
  WebLLMMirrorOptions,
  WebLLMModelSummary,
} from './types';

type WebLLMModule = typeof import('@mlc-ai/web-llm');

function toModelScopeMlcUrl(hfUrl: string, baseHost: string): string {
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
  const source = resolveMirrorSource(mirror.preset, mirror.customHost);
  return {
    ...baseConfig,
    model_list: baseConfig.model_list.map((record) => {
      const modelUrl =
        source.revision === 'master'
          ? toModelScopeMlcUrl(record.model, source.host)
          : record.model.replace(/^https:\/\/huggingface\.co/, source.host);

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

export function getLightweightWebLLMModels(): WebLLMModelSummary[] {
  return LIGHTWEIGHT_WEBLLM_MODELS;
}

export class LocalAIClient {
  private aiWorker: Worker | null = null;
  private aiProxy: Remote<AIWorkerApi> | null = null;
  private webllmModulePromise: Promise<WebLLMModule> | null = null;
  private webllmChunkLoaded = false;
  private llmWorker: Worker | null = null;
  private llmEngine: WebWorkerMLCEngine | null = null;
  private loadedLlmModelId: string | null = null;
  private onRuntimeChange?: (footprint: RuntimeFootprint) => void;

  constructor(options?: { onRuntimeChange?: (footprint: RuntimeFootprint) => void }) {
    this.onRuntimeChange = options?.onRuntimeChange;
  }

  getRuntimeFootprint(): RuntimeFootprint {
    const modelMeta = this.loadedLlmModelId
      ? LIGHTWEIGHT_WEBLLM_MODELS.find((m) => m.model_id === this.loadedLlmModelId)
      : undefined;

    return {
      webllmChunkLoaded: this.webllmChunkLoaded,
      aiWorkerActive: this.aiWorker !== null,
      llmWorkerActive: this.llmWorker !== null,
      loadedLlmModelId: this.loadedLlmModelId,
      estimatedVramMB:
        modelMeta?.vram_required_MB !== undefined ? Math.round(modelMeta.vram_required_MB) : null,
    };
  }

  private emitRuntimeChange(): void {
    this.onRuntimeChange?.(this.getRuntimeFootprint());
  }

  private getAiProxy(): Remote<AIWorkerApi> {
    if (!this.aiWorker || !this.aiProxy) {
      this.aiWorker = new Worker(new URL('./workers/ai.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.aiProxy = wrap<AIWorkerApi>(this.aiWorker);
      this.emitRuntimeChange();
    }
    return this.aiProxy;
  }

  private async loadWebLLMModule(): Promise<WebLLMModule> {
    if (!this.webllmModulePromise) {
      this.webllmModulePromise = import('@mlc-ai/web-llm').then((mod) => {
        this.webllmChunkLoaded = true;
        this.emitRuntimeChange();
        return mod;
      });
    }
    return this.webllmModulePromise;
  }

  private async ensureLlmEngine(): Promise<{
    engine: WebWorkerMLCEngine;
    prebuiltAppConfig: AppConfig;
  }> {
    const mod = await this.loadWebLLMModule();
    if (!this.llmWorker || !this.llmEngine) {
      this.llmWorker = new Worker(new URL('./workers/llm.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.llmEngine = new mod.WebWorkerMLCEngine(this.llmWorker);
      this.emitRuntimeChange();
    }
    return {
      engine: this.llmEngine,
      prebuiltAppConfig: mod.prebuiltAppConfig,
    };
  }

  private destroyLlmWorker(): void {
    if (this.llmWorker) {
      this.llmWorker.terminate();
      this.llmWorker = null;
    }
    this.llmEngine = null;
    this.loadedLlmModelId = null;
    this.emitRuntimeChange();
  }

  async initEmbedding(
    config: EmbeddingInitConfig,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<EmbeddingInitResult> {
    return this.getAiProxy().initEmbedding(config, onProgress ? proxy(onProgress) : undefined);
  }

  async indexDocuments(docs: RagDocumentInput[]): Promise<RagIndexStats> {
    return this.getAiProxy().indexDocuments(docs);
  }

  async searchIndex(
    query: string,
    mode: SearchMode,
    limit = 5
  ): Promise<{ hits: RagSearchHit[]; searchMs: number }> {
    return this.getAiProxy().searchIndex(query, mode, limit);
  }

  async getRagStats(): Promise<RagIndexStats> {
    if (!this.aiProxy) {
      return {
        docCount: 0,
        chunkCount: 0,
        dimension: null,
        lastEmbedMs: null,
      };
    }
    return this.aiProxy.getStats();
  }

  compareRetrieval(cases: RetrievalCase[]) {
    return this.getAiProxy().compareRetrieval(cases);
  }

  async clearRagIndex(): Promise<RagIndexStats> {
    return this.getAiProxy().clearIndex();
  }

  async disposeEmbedding(): Promise<void> {
    if (!this.aiProxy) return;
    await this.aiProxy.disposeEmbedding();
  }

  async initLocalLLM(
    modelId: string,
    mirror: WebLLMMirrorOptions,
    onProgress?: (progress: ModelDownloadProgress) => void
  ): Promise<void> {
    onProgress?.({
      source: 'llm',
      status: 'chunk',
      progress: 0,
      text: this.webllmChunkLoaded
        ? '正在唤醒本地 WebLLM Worker…'
        : '正在按需动态加载 WebLLM 运行时分包…',
    });

    const { engine, prebuiltAppConfig } = await this.ensureLlmEngine();

    engine.setInitProgressCallback((report: InitProgressReport) => {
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
        engine.setAppConfig(rewriteModelMirror(prebuiltAppConfig, mirror, wasmProxy));
        await engine.reload(modelId);
        this.loadedLlmModelId = modelId;
        this.emitRuntimeChange();
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const label = wasmProxy ?? 'direct-github';
        console.warn(`[LocalAIClient] WebLLM 加载失败 (${label}):`, err);
        errors.push(`[${label}] ${msg}`);
        if (!/fetch|network|wasm|failed to load|timeout|cors/i.test(msg)) {
          break;
        }
      }
    }

    if (!this.loadedLlmModelId) {
      this.destroyLlmWorker();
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
    if (!this.loadedLlmModelId || !this.llmEngine) {
      throw new Error('本地 WebLLM 模型尚未加载。');
    }

    const engine = this.llmEngine;
    const activeModel = this.loadedLlmModelId;
    const { messages, onDelta, signal } = params;
    const startedAt = performance.now();
    let ttftMs: number | null = null;
    let fullText = '';
    let usage: CompletionUsage | null = null;
    let finishReason: string | undefined;

    const onAbort = () => {
      engine.interruptGenerate();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const stream = await engine.chat.completions.create({
        messages,
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0.4,
        max_tokens: 4096,
      });

      for await (const chunk of stream) {
        if (signal?.aborted) break;
        if (chunk.usage) {
          usage = chunk.usage;
        }
        const choice = chunk.choices[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        const delta = choice?.delta?.content;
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

    if (usage) {
      const engineTtftMs =
        usage.extra?.time_to_first_token_s > 0
          ? Math.round(usage.extra.time_to_first_token_s * 1000)
          : ttftMs;
      const prefillTps =
        usage.extra?.prefill_tokens_per_s > 0
          ? Number(usage.extra.prefill_tokens_per_s.toFixed(1))
          : null;
      const decodeTps =
        usage.extra?.decode_tokens_per_s > 0
          ? Number(usage.extra.decode_tokens_per_s.toFixed(1))
          : null;
      const tpotMs =
        usage.extra?.time_per_output_token_s > 0
          ? Number((usage.extra.time_per_output_token_s * 1000).toFixed(1))
          : null;

      return {
        target: 'local-webgpu',
        model: activeModel,
        finishReason,
        ttftMs: engineTtftMs,
        totalMs,
        tpotMs,
        outputChars: fullText.length,
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        prefillTokensPerSec: prefillTps,
        decodeTokensPerSec: decodeTps,
        tokensPerSec: decodeTps,
        tokenSource: 'exact',
      };
    }

    const estPromptTokens = estimateMessagesTokens(messages);
    const estCompletionTokens = estimateTokenCount(fullText);
    const decodeSeconds = Math.max(0.05, (totalMs - (ttftMs ?? 0)) / 1000);
    const fallbackDecodeTps = Number((estCompletionTokens / decodeSeconds).toFixed(1));
    const fallbackPrefillTps =
      ttftMs && ttftMs > 0 ? Number((estPromptTokens / (ttftMs / 1000)).toFixed(1)) : null;
    const fallbackTpotMs =
      estCompletionTokens > 1
        ? Number(((totalMs - (ttftMs ?? 0)) / (estCompletionTokens - 1)).toFixed(1))
        : null;

    return {
      target: 'local-webgpu',
      model: activeModel,
      finishReason,
      ttftMs,
      totalMs,
      tpotMs: fallbackTpotMs,
      outputChars: fullText.length,
      promptTokens: estPromptTokens,
      completionTokens: estCompletionTokens,
      prefillTokensPerSec: fallbackPrefillTps,
      decodeTokensPerSec: fallbackDecodeTps,
      tokensPerSec: fallbackDecodeTps,
      tokenSource: 'estimated',
    };
  }

  async unloadLocalLLM(): Promise<void> {
    if (this.llmEngine) {
      try {
        await this.llmEngine.unload();
      } catch (err) {
        console.warn('[LocalAIClient] WebLLM unload warning:', err);
      }
    }
    this.destroyLlmWorker();
  }

  dispose(): void {
    if (this.aiWorker) {
      this.aiWorker.terminate();
      this.aiWorker = null;
      this.aiProxy = null;
    }
    this.destroyLlmWorker();
  }
}
