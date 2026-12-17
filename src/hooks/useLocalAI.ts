import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseAssistantReply } from '../kit/assistantReply';
import { LocalAIClient, getLightweightWebLLMModels } from '../kit/client';
import { probeHardwareCapabilities } from '../kit/gpuProbe';
import { resolveMirrorSource } from '../kit/mirror';
import { clearModelCaches, inspectStorageCaches } from '../kit/modelCache';
import { completedChatHistory, decideInferenceRoute, streamCloudChatCompletion } from '../kit/router';
import type {
  CacheStats,
  ChatTurn,
  CloudApiConfig,
  CloudPrivacyMode,
  EmbeddingInitResult,
  HardwareCapabilities,
  MirrorPreset,
  ModelDownloadProgress,
  RagDocumentInput,
  RagIndexStats,
  RagSearchHit,
  RoutePolicy,
  RetrievalCase,
  RuntimeFootprint,
  SearchMode,
  VramIdleTimeoutSec,
} from '../kit/types';

export const EMBEDDING_PRESETS = [
  {
    id: 'Xenova/bge-small-zh-v1.5',
    label: 'bge-small-zh-v1.5（中文优先 · 轻量推荐）',
  },
  {
    id: 'onnx-community/all-MiniLM-L6-v2-ONNX',
    label: 'all-MiniLM-L6-v2-ONNX（英文通用 · ~23MB）',
  },
  {
    id: 'Xenova/bge-small-en-v1.5',
    label: 'bge-small-en-v1.5（英文高精）',
  },
] as const;

// A queued Comlink call can finish after the user has cancelled this turn.
function waitForRetrieval(lookup: Promise<{ hits: RagSearchHit[] }>, signal: AbortSignal) {
  return new Promise<{ hits: RagSearchHit[] } | null>(resolve => {
    const stop = () => resolve(null);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    lookup.then(resolve, stop).finally(() => signal.removeEventListener('abort', stop));
  });
}

export function useLocalAI() {
  const clientRef = useRef<LocalAIClient | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextTurnId = useRef(0);
  const lastLlmActiveAtRef = useRef<number>(Date.now());
  const llmBusyRef = useRef(false);

  const webllmModels = useMemo(() => getLightweightWebLLMModels(), []);

  const [runtimeFootprint, setRuntimeFootprint] = useState<RuntimeFootprint>({
    webllmChunkLoaded: false,
    aiWorkerActive: false,
    llmWorkerActive: false,
    loadedLlmModelId: null,
    estimatedVramMB: null,
  });

  const [capabilities, setCapabilities] = useState<HardwareCapabilities | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [cacheMessage, setCacheMessage] = useState('');

  const [mirrorPreset, setMirrorPreset] = useState<MirrorPreset>('modelscope');
  const [customMirrorHost, setCustomMirrorHost] = useState<string>('https://cdn.your-company.com/hf-models');
  const mirrorSource = resolveMirrorSource(mirrorPreset, customMirrorHost);
  const remoteHost = mirrorSource.host;

  const [embeddingModelId, setEmbeddingModelId] = useState<string>(EMBEDDING_PRESETS[0].id);
  const [embeddingDevice, setEmbeddingDevice] = useState<'auto' | 'webgpu' | 'wasm'>('auto');
  const [embeddingLoading, setEmbeddingLoading] = useState(false);
  const [embeddingInfo, setEmbeddingInfo] = useState<EmbeddingInitResult | null>(null);
  const [embeddingProgress, setEmbeddingProgress] = useState<ModelDownloadProgress | null>(null);
  const [embeddingError, setEmbeddingError] = useState<string | null>(null);

  const [ragStats, setRagStats] = useState<RagIndexStats>({
    docCount: 0,
    chunkCount: 0,
    dimension: null,
    lastEmbedMs: null,
  });
  const [indexing, setIndexing] = useState(false);
  const [searchHits, setSearchHits] = useState<RagSearchHit[]>([]);
  const [lastSearchMs, setLastSearchMs] = useState<number | null>(null);
  const [ragError, setRagError] = useState<string | null>(null);

  const [llmModelId, setLlmModelId] = useState<string>(
    webllmModels[0]?.model_id ?? 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC'
  );
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmReadyModel, setLlmReadyModel] = useState<string | null>(null);
  const [llmProgress, setLlmProgress] = useState<ModelDownloadProgress | null>(null);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [llmIdleTimeoutSec, setLlmIdleTimeoutSec] = useState<VramIdleTimeoutSec>(300);
  const [llmIdleRemainingSec, setLlmIdleRemainingSec] = useState<number | null>(null);
  const [llmAutoReleaseNotice, setLlmAutoReleaseNotice] = useState<string | null>(null);

  const [routePolicy, setRoutePolicy] = useState<RoutePolicy>('auto');
  const [cloudPrivacyMode, setCloudPrivacyMode] = useState<CloudPrivacyMode>('redact-pii');
  const [cloudConfig, setCloudConfig] = useState<CloudApiConfig>({
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  });
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [streaming, setStreaming] = useState(false);

  const refreshProbe = useCallback(async () => {
    const caps = await probeHardwareCapabilities();
    setCapabilities(caps);
    return caps;
  }, []);

  const refreshCaches = useCallback(async () => {
    const stats = await inspectStorageCaches();
    setCacheStats(stats);
    return stats;
  }, []);

  useEffect(() => {
    const client = new LocalAIClient({
      onRuntimeChange: (footprint) => setRuntimeFootprint(footprint),
    });
    clientRef.current = client;
    setRuntimeFootprint(client.getRuntimeFootprint());
    void refreshProbe();
    void refreshCaches();
    return () => {
      abortRef.current?.abort();
      client.dispose();
      clientRef.current = null;
    };
  }, [refreshProbe, refreshCaches]);

  const clearCaches = useCallback(async () => {
    try {
      const removed = await clearModelCaches(EMBEDDING_PRESETS.map(m => m.id), webllmModels);
      setCacheMessage(`已清理 ${removed} 个模型缓存文件`);
      await refreshCaches();
    } catch (err) {
      setCacheMessage(`清理失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [refreshCaches, webllmModels]);

  const initEmbedding = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    setEmbeddingLoading(true);
    setEmbeddingError(null);
    setEmbeddingInfo(null);
    setEmbeddingProgress(null);
    setSearchHits([]);
    setLastSearchMs(null);
    try {
      const result = await client.initEmbedding(
        {
          modelId: embeddingModelId,
          device: embeddingDevice,
          remoteHost: mirrorSource.host,
          revision: mirrorSource.revision,
          remotePathTemplate: mirrorSource.pathTemplate,
        },
        (progress) => setEmbeddingProgress(progress)
      );
      setEmbeddingInfo(result);
      const stats = await client.getRagStats();
      setRagStats(stats);
      await refreshCaches();
    } catch (err) {
      setEmbeddingError(err instanceof Error ? err.message : String(err));
      setEmbeddingProgress(null);
      setRagStats(await client.getRagStats());
    } finally {
      setEmbeddingLoading(false);
    }
  }, [embeddingModelId, embeddingDevice, mirrorSource.host, mirrorSource.pathTemplate, mirrorSource.revision, refreshCaches]);

  const disposeEmbedding = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    await client.disposeEmbedding();
    setEmbeddingInfo(null);
    setEmbeddingProgress(null);
  }, []);

  const indexDocuments = useCallback(async (docs: RagDocumentInput[]) => {
    const client = clientRef.current;
    if (!client) return;
    setIndexing(true);
    setRagError(null);
    try {
      const stats = await client.indexDocuments(docs);
      setRagStats(stats);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : String(err));
    } finally {
      setIndexing(false);
    }
  }, []);

  const searchRag = useCallback(async (query: string, mode: SearchMode) => {
    const client = clientRef.current;
    if (!client) return;
    setRagError(null);
    try {
      const { hits, searchMs } = await client.searchIndex(query, mode, 5);
      setSearchHits(hits);
      setLastSearchMs(searchMs);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const clearRag = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    const stats = await client.clearRagIndex();
    setRagStats(stats);
    setSearchHits([]);
    setLastSearchMs(null);
  }, []);

  const compareRetrieval = useCallback(async (cases: RetrievalCase[]) => {
    if (!clientRef.current) throw new Error('本地引擎尚未就绪。');
    return clientRef.current.compareRetrieval(cases);
  }, []);

  const initLlm = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    llmBusyRef.current = true;
    setLlmLoading(true);
    setLlmError(null);
    setLlmAutoReleaseNotice(null);
    try {
      await client.initLocalLLM(
        llmModelId,
        { preset: mirrorPreset, customHost: customMirrorHost },
        (progress) => setLlmProgress(progress)
      );
      lastLlmActiveAtRef.current = Date.now();
      setLlmReadyModel(llmModelId);
      await refreshCaches();
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      llmBusyRef.current = false;
      lastLlmActiveAtRef.current = Date.now();
      setLlmLoading(false);
    }
  }, [llmModelId, mirrorPreset, customMirrorHost, refreshCaches]);

  const unloadLlm = useCallback(
    async (reason: 'manual' | 'idle-timeout' = 'manual') => {
      const client = clientRef.current;
      if (!client) return;
      if (reason === 'idle-timeout' && (llmBusyRef.current || abortRef.current)) {
        return;
      }
      const prevFootprint = client.getRuntimeFootprint();
      const releasedModel = prevFootprint.loadedLlmModelId;
      const releasedVram = prevFootprint.estimatedVramMB;

      llmBusyRef.current = true;
      try {
        await client.unloadLocalLLM();
        setLlmReadyModel(null);
        setLlmProgress(null);
        setLlmIdleRemainingSec(null);
        if (reason === 'idle-timeout' && releasedModel) {
          const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
          setLlmAutoReleaseNotice(
            `已于 ${timeStr} 空闲超时自动释放 ${releasedModel}${
              releasedVram ? `（回收 ~${releasedVram} MB VRAM 并销毁 Worker 线程）` : ''
            }。模型权重仍保留在本地缓存，可随时秒级重载。`
          );
        } else if (reason === 'manual') {
          setLlmAutoReleaseNotice(null);
        }
      } finally {
        llmBusyRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    if (!llmReadyModel || llmIdleTimeoutSec <= 0) {
      setLlmIdleRemainingSec(null);
      return;
    }

    lastLlmActiveAtRef.current = Date.now();
    setLlmIdleRemainingSec(llmIdleTimeoutSec);

    const timer = window.setInterval(() => {
      if (llmBusyRef.current || streaming || llmLoading || abortRef.current) {
        lastLlmActiveAtRef.current = Date.now();
        setLlmIdleRemainingSec(llmIdleTimeoutSec);
        return;
      }

      const elapsedSec = (Date.now() - lastLlmActiveAtRef.current) / 1000;
      const remaining = Math.max(0, Math.ceil(llmIdleTimeoutSec - elapsedSec));
      setLlmIdleRemainingSec(remaining);

      if (remaining <= 0) {
        window.clearInterval(timer);
        void unloadLlm('idle-timeout');
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [llmReadyModel, llmIdleTimeoutSec, streaming, llmLoading, unloadLlm]);

  const abortGeneration = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const sendMessage = useCallback(
    async (prompt: string, useRagContext: boolean) => {
      const client = clientRef.current;
      const trimmed = prompt.trim();
      if (!client || !trimmed || streaming || abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);

      const id = ++nextTurnId.current;
      const assistantId = 'a_' + id;
      const retrieve = useRagContext && ragStats.chunkCount > 0;
      setChatTurns(prev => [...prev,
        { id: 'u_' + id, role: 'user', content: trimmed },
        { id: assistantId, role: 'assistant', content: retrieve ? '正在检索本地文档…' : '' },
      ]);
      const updateAnswer = (patch: Partial<ChatTurn>) => {
        setChatTurns(prev => prev.map(turn => turn.id === assistantId ? { ...turn, ...patch } : turn));
      };
      let rawAnswer = '';

      try {
        let citations: RagSearchHit[] = [];
        if (retrieve) {
          const mode = embeddingInfo ? 'hybrid' : 'fulltext';
          const result = await waitForRetrieval(client.searchIndex(trimmed, mode, 3), controller.signal);
          citations = result?.hits ?? [];
        }
        controller.signal.throwIfAborted();
        const contextBlock = citations.length
          ? `以下是从本地知识库检索到的参考片段，请优先依据这些内容简洁作答：\n${citations
              .map((c, i) => `[${i + 1}] (${c.title}) ${c.content}`).join('\n\n')}`
          : '你是一个严谨的前端与 AI 工程助手，请用简洁清晰的中文回答。';
        const messages = [
          { role: 'system' as const, content: contextBlock },
          ...completedChatHistory(chatTurns),
          { role: 'user' as const, content: trimmed },
        ];
        const routeDecision = decideInferenceRoute({
          policy: routePolicy,
          cloudPrivacyMode,
          messages,
          capabilities,
          localLlmReady: Boolean(llmReadyModel),
          cloudConfigured: Boolean(cloudConfig.baseUrl && cloudConfig.apiKey),
        });
        const blocked = routeDecision.target === 'blocked';
        updateAnswer({
          content: blocked ? routeDecision.reason : '',
          routeDecision, citations: citations.length ? citations : undefined,
        });
        if (blocked) return;

        const updateContent = (text: string) => {
          rawAnswer = text;
          updateAnswer(parseAssistantReply(text, true));
        };

        const isCloudRoute =
          routeDecision.target === 'cloud-api' || routeDecision.target === 'cloud-redacted';

        if (!isCloudRoute) {
          llmBusyRef.current = true;
          lastLlmActiveAtRef.current = Date.now();
        }

        const outcome = isCloudRoute
          ? await streamCloudChatCompletion({
              config: cloudConfig,
              messages,
              redactPii: routeDecision.target === 'cloud-redacted',
              onDelta: updateContent,
              signal: controller.signal,
            })
          : {
              metrics: await client.streamLocalChat({
                messages,
                onDelta: updateContent,
                signal: controller.signal,
              }),
              redactionAudit: undefined,
            };

        controller.signal.throwIfAborted();
        updateAnswer({
          ...parseAssistantReply(rawAnswer, false),
          metrics: outcome.metrics,
          redactionAudit: outcome.redactionAudit,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          updateAnswer({ ...parseAssistantReply(rawAnswer, true), interrupted: true });
        } else {
          const message = err instanceof Error ? err.message : String(err);
          updateAnswer({ content: `⚠️ 推理执行失败：${message}` });
        }
      } finally {
        if (llmBusyRef.current) {
          llmBusyRef.current = false;
          lastLlmActiveAtRef.current = Date.now();
        }
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [
      streaming,
      ragStats.chunkCount,
      embeddingInfo,
      routePolicy,
      cloudPrivacyMode,
      capabilities,
      llmReadyModel,
      cloudConfig,
      chatTurns,
    ]
  );

  return {
    capabilities,
    runtimeFootprint,
    cacheStats,
    cacheMessage,
    mirrorPreset,
    setMirrorPreset,
    customMirrorHost,
    setCustomMirrorHost,
    remoteHost,
    embeddingModelId,
    setEmbeddingModelId,
    embeddingDevice,
    setEmbeddingDevice,
    embeddingLoading,
    embeddingInfo,
    embeddingProgress,
    embeddingError,
    ragStats,
    indexing,
    searchHits,
    lastSearchMs,
    ragError,
    webllmModels,
    llmModelId,
    setLlmModelId,
    llmLoading,
    llmReadyModel,
    llmProgress,
    llmError,
    llmIdleTimeoutSec,
    setLlmIdleTimeoutSec,
    llmIdleRemainingSec,
    llmAutoReleaseNotice,
    routePolicy,
    setRoutePolicy,
    cloudPrivacyMode,
    setCloudPrivacyMode,
    cloudConfig,
    setCloudConfig,
    chatTurns,
    setChatTurns,
    streaming,
    refreshProbe,
    refreshCaches,
    clearCaches,
    initEmbedding,
    disposeEmbedding,
    indexDocuments,
    searchRag,
    compareRetrieval,
    clearRag,
    initLlm,
    unloadLlm,
    sendMessage,
    abortGeneration,
  };
}

export type LocalAIController = ReturnType<typeof useLocalAI>;
