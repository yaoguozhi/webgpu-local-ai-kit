import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  Activity,
  Cpu,
  Database,
  FileText,
  HardDrive,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { EMBEDDING_PRESETS, useLocalAI } from './hooks/useLocalAI';
import { formatBytes } from './kit/modelCache';
import type { MirrorPreset, RoutePolicy, SearchMode } from './kit/types';

type ActiveTab = 'probe' | 'rag' | 'hybrid';

const SAMPLE_DOC_MODULES = import.meta.glob<string>('../sample-docs/*.{md,txt}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const SAMPLE_DOCS = Object.entries(SAMPLE_DOC_MODULES)
  .sort(([pathA], [pathB]) => pathA.localeCompare(pathB))
  .map(([filePath, content]) => {
    const fileName = filePath.split('/').pop() ?? filePath;
    return {
      id: `sample_${fileName}`,
      title: fileName,
      content,
    };
  });

export default function App() {
  const ai = useLocalAI();
  const [activeTab, setActiveTab] = useState<ActiveTab>('probe');

  // Tab 2 state
  const [docTitle, setDocTitle] = useState('自定义研发笔记.md');
  const [docContent, setDocContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('WebGPU 不支持时如何降级？');
  const [searchMode, setSearchMode] = useState<SearchMode>('hybrid');

  // Tab 3 state
  const [chatInput, setChatInput] = useState(
    '[隐私] 总结一下文档中关于 WebGPU 降级和显存释放的注意事项'
  );
  const [useRagContext, setUseRagContext] = useState(true);
  const chatBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [ai.chatTurns]);

  const handleSendChat = () => {
    const trimmed = chatInput.trim();
    if (!trimmed || ai.streaming) return;
    setChatInput('');
    void ai.sendMessage(trimmed, useRagContext);
  };

  const handleChatKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      event.nativeEvent.keyCode !== 229
    ) {
      event.preventDefault();
      handleSendChat();
    }
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const docs = await Promise.all(
      Array.from(files).map(async (file) => ({
        id: `file_${file.name}_${file.lastModified}`,
        title: file.name,
        content: await file.text(),
      }))
    );
    await ai.indexDocuments(docs);
    event.target.value = '';
  };

  const tierPillClass = !ai.capabilities
    ? 'pill'
    : ai.capabilities.webgpuSupported
      ? 'pill ok'
      : ai.capabilities.wasmSimdSupported
        ? 'pill warn'
        : 'pill err';

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1 className="brand-title">
            <Cpu size={22} color="#3b82f6" />
            WebGPU Local AI Kit
          </h1>
          <p className="brand-sub">
            浏览器端侧智能技术储备台 · React + TypeScript + Web Worker + Transformers.js + Orama + WebLLM
          </p>
        </div>

        <div className="status-pills">
          <span className={tierPillClass}>
            <Activity size={13} />
            推荐算力层：{ai.capabilities?.recommendedTier ?? '探测中...'}
          </span>
          <span className={ai.embeddingInfo ? 'pill ok' : 'pill'}>
            Embedding：{ai.embeddingInfo ? `${ai.embeddingInfo.activeDevice} (${ai.embeddingInfo.dimension}d)` : '未加载'}
          </span>
          <span className={ai.llmReadyModel ? 'pill ok' : 'pill'}>
            WebLLM：{ai.llmReadyModel ? '已就绪' : '未加载'}
          </span>
        </div>
      </header>

      <nav className="tabs">
        <button
          className={`tab-btn ${activeTab === 'probe' ? 'active' : ''}`}
          onClick={() => setActiveTab('probe')}
        >
          <HardDrive size={15} />
          1. 硬件探测与镜像 / 缓存底座
        </button>
        <button
          className={`tab-btn ${activeTab === 'rag' ? 'active' : ''}`}
          onClick={() => setActiveTab('rag')}
        >
          <Database size={15} />
          2. 本地 RAG 混合检索实验室
        </button>
        <button
          className={`tab-btn ${activeTab === 'hybrid' ? 'active' : ''}`}
          onClick={() => setActiveTab('hybrid')}
        >
          <MessageSquare size={15} />
          3. 端侧生成与端云混合路由
        </button>
      </nav>

      {activeTab === 'probe' && (
        <div className="grid-2">
          <section className="card">
            <div className="card-title">
              <span>WebGPU & 运行时能力探测</span>
              <button className="btn" onClick={() => void ai.refreshProbe()}>
                <RefreshCw size={14} /> 重新探测
              </button>
            </div>

            {ai.capabilities ? (
              <>
                <div className="kv-list" style={{ marginBottom: 12 }}>
                  <div className="kv-row">
                    <span className="kv-key">WebGPU 支持</span>
                    <span className="kv-val">
                      {ai.capabilities.webgpuSupported ? '✅ 支持' : '❌ 不支持'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">shader-f16 半精度扩展</span>
                    <span className="kv-val">
                      {ai.capabilities.shaderF16Supported ? '✅ 支持' : '⚠️ 不支持'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">WASM SIMD 降级能力</span>
                    <span className="kv-val">
                      {ai.capabilities.wasmSimdSupported ? '✅ 支持' : '❌ 不支持'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">COOP / COEP 隔离</span>
                    <span className="kv-val">
                      {ai.capabilities.crossOriginIsolated ? '✅ 已开启' : '⚠️ 未开启'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">GPU 适配器</span>
                    <span className="kv-val">
                      {ai.capabilities.adapterInfo
                        ? [
                            ai.capabilities.adapterInfo.vendor,
                            ai.capabilities.adapterInfo.architecture,
                            ai.capabilities.adapterInfo.description,
                          ]
                            .filter(Boolean)
                            .join(' / ') || '已获取（浏览器隐私脱敏）'
                        : '无'}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">maxBufferSize / Storage</span>
                    <span className="kv-val">
                      {ai.capabilities.limits
                        ? `${ai.capabilities.limits.maxBufferSizeMB ?? '-'} MB / ${ai.capabilities.limits.maxStorageBufferBindingSizeMB ?? '-'} MB`
                        : '-'}
                    </span>
                  </div>
                </div>

                {ai.capabilities.notes.length > 0 && (
                  <div className="hit-card">
                    <div className="form-label" style={{ marginBottom: 4 }}>
                      诊断与降级建议
                    </div>
                    {ai.capabilities.notes.map((note, idx) => (
                      <div key={idx} className="muted" style={{ marginBottom: 4 }}>
                        • {note}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="muted">正在探测浏览器硬件能力...</p>
            )}
          </section>

          <section className="card">
            <div className="card-title">
              <span>镜像源与 Embedding 引擎初始化</span>
            </div>

            <div className="form-group">
              <label className="form-label">模型权重下载源（国内推荐 ModelScope 或自建 OSS）</label>
              <select
                value={ai.mirrorPreset}
                onChange={(e) => ai.setMirrorPreset(e.target.value as MirrorPreset)}
              >
                <option value="modelscope">ModelScope 魔搭（国内直连 · 推荐）</option>
                <option value="hf-mirror">HF-Mirror（https://hf-mirror.com，当前会 308 跳回官方源）</option>
                <option value="huggingface">Hugging Face 官方源（https://huggingface.co）</option>
                <option value="custom">自定义 OSS / CDN 地址</option>
              </select>
            </div>

            {ai.mirrorPreset === 'custom' && (
              <div className="form-group">
                <label className="form-label">自定义镜像基地址</label>
                <input
                  type="url"
                  value={ai.customMirrorHost}
                  onChange={(e) => ai.setCustomMirrorHost(e.target.value)}
                  placeholder="https://cdn.your-company.com/hf-models"
                />
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Embedding 轻量模型</label>
              <select
                value={ai.embeddingModelId}
                onChange={(e) => ai.setEmbeddingModelId(e.target.value)}
              >
                {EMBEDDING_PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">执行后端策略</label>
              <select
                value={ai.embeddingDevice}
                onChange={(e) =>
                  ai.setEmbeddingDevice(e.target.value as 'auto' | 'webgpu' | 'wasm')
                }
              >
                <option value="auto">auto（优先 WebGPU，失败自动降级 WASM）</option>
                <option value="webgpu">仅 WebGPU</option>
                <option value="wasm">强制 WASM（用于 Benchmark 对比）</option>
              </select>
            </div>

            <div className="btn-row" style={{ marginBottom: 12 }}>
              <button
                className="btn primary"
                disabled={ai.embeddingLoading}
                onClick={() => void ai.initEmbedding()}
              >
                {ai.embeddingLoading ? '正在加载模型...' : '加载 Embedding 模型'}
              </button>
              <button
                className="btn danger"
                disabled={!ai.embeddingInfo}
                onClick={() => void ai.disposeEmbedding()}
              >
                释放模型显存
              </button>
            </div>

            {ai.embeddingProgress && (
              <div style={{ marginBottom: 12 }}>
                <div className="muted" style={{ marginBottom: 4 }}>
                  [{ai.embeddingProgress.status}] {ai.embeddingProgress.file ?? ''}{' '}
                  {ai.embeddingProgress.progress !== undefined
                    ? `(${ai.embeddingProgress.progress.toFixed(1)}%)`
                    : ''}
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${ai.embeddingProgress.progress ?? 15}%` }}
                  />
                </div>
              </div>
            )}

            {ai.embeddingInfo && (
              <div className="kv-list" style={{ marginBottom: 12 }}>
                <div className="kv-row">
                  <span className="kv-key">实际激活后端</span>
                  <span className="kv-val">{ai.embeddingInfo.activeDevice}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">向量维度 / 初始化耗时</span>
                  <span className="kv-val">
                    {ai.embeddingInfo.dimension}d / {ai.embeddingInfo.loadTimeMs} ms
                  </span>
                </div>
              </div>
            )}

            {ai.embeddingError && (
              <div className="pill err" style={{ borderRadius: 8, padding: '8px 10px' }}>
                {ai.embeddingError}
              </div>
            )}

            <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '16px 0' }} />

            <div className="card-title">
              <span>Cache API & OPFS 本地模型缓存</span>
              <div className="btn-row">
                <button className="btn" onClick={() => void ai.refreshCaches()}>
                  刷新
                </button>
                <button className="btn danger" onClick={() => void ai.clearCaches()}>
                  <Trash2 size={14} /> 清空缓存
                </button>
              </div>
            </div>

            {ai.cacheStats ? (
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">浏览器存储配额占用</span>
                  <span className="kv-val">
                    {ai.cacheStats.storageEstimate
                      ? `${ai.cacheStats.storageEstimate.usageMB} MB / ${ai.cacheStats.storageEstimate.quotaMB} MB`
                      : '不可用'}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">CacheStorage 命名空间</span>
                  <span className="kv-val">
                    {ai.cacheStats.cacheNames.length > 0
                      ? ai.cacheStats.cacheNames
                          .map((c) => `${c.name}(${c.entriesCount})`)
                          .join(', ')
                      : '空'}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">OPFS 文件数</span>
                  <span className="kv-val">
                    {ai.cacheStats.opfsFiles.length > 0
                      ? `${ai.cacheStats.opfsFiles.length} 个（合计 ${formatBytes(
                          ai.cacheStats.opfsFiles.reduce((acc, f) => acc + f.sizeBytes, 0)
                        )}）`
                      : '空'}
                  </span>
                </div>
              </div>
            ) : (
              <p className="muted">读取缓存中...</p>
            )}
          </section>
        </div>
      )}

      {activeTab === 'rag' && (
        <div className="grid-2">
          <section className="card">
            <div className="card-title">
              <span>文档入库（Worker 内分块 + 本地向量化）</span>
              <div className="btn-row">
                <button
                  className="btn primary"
                  disabled={!ai.embeddingInfo || ai.indexing || SAMPLE_DOCS.length === 0}
                  onClick={() => void ai.indexDocuments(SAMPLE_DOCS)}
                >
                  <FileText size={14} />
                  {ai.indexing ? '向量化中...' : `注入 ${SAMPLE_DOCS.length} 篇示例文档`}
                </button>
                <button className="btn danger" onClick={() => void ai.clearRag()}>
                  清空索引
                </button>
              </div>
            </div>

            {!ai.embeddingInfo && (
              <div className="pill warn" style={{ marginBottom: 12, borderRadius: 8, padding: '8px 10px' }}>
                请先在「1. 硬件探测与镜像 / 缓存底座」加载 Embedding 模型，再导入文档计算向量。
              </div>
            )}

            <div className="grid-3" style={{ marginBottom: 12 }}>
              <div className="metric-box">
                <div className="metric-label">已索引文档</div>
                <div className="metric-val">{ai.ragStats.docCount}</div>
              </div>
              <div className="metric-box">
                <div className="metric-label">总切片数 (Chunks)</div>
                <div className="metric-val">{ai.ragStats.chunkCount}</div>
              </div>
              <div className="metric-box">
                <div className="metric-label">最近向量化耗时</div>
                <div className="metric-val">
                  {ai.ragStats.lastEmbedMs !== null ? `${ai.ragStats.lastEmbedMs} ms` : '-'}
                </div>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">批量导入本地 .md / .txt 文件</label>
              <label className="btn" style={{ width: 'fit-content' }}>
                <Upload size={14} /> 选择文件入库
                <input
                  type="file"
                  accept=".md,.txt,.json"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => void handleFileUpload(e)}
                />
              </label>
            </div>

            <div className="form-group">
              <label className="form-label">或粘贴自定义文本入库</label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="文档标题"
                style={{ marginBottom: 8 }}
              />
              <textarea
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="在此粘贴技术文档或业务 FAQ..."
              />
            </div>

            <button
              className="btn primary"
              disabled={!ai.embeddingInfo || ai.indexing || !docContent.trim()}
              onClick={async () => {
                await ai.indexDocuments([{ title: docTitle || '未命名文档', content: docContent }]);
                setDocContent('');
              }}
            >
              分块并写入 Orama 本地索引
            </button>

            {ai.ragError && (
              <div className="pill err" style={{ marginTop: 12, borderRadius: 8, padding: '8px 10px' }}>
                {ai.ragError}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-title">
              <span>Orama 混合检索调试（BM25 + 向量相似度）</span>
              {ai.lastSearchMs !== null && (
                <span className="pill info">耗时 {ai.lastSearchMs} ms</span>
              )}
            </div>

            <div className="form-group">
              <label className="form-label">检索模式</label>
              <select
                value={searchMode}
                onChange={(e) => setSearchMode(e.target.value as SearchMode)}
              >
                <option value="hybrid">Hybrid 混合检索（BM25 0.35 + 向量 0.65）</option>
                <option value="vector">纯 Vector 语义检索</option>
                <option value="fulltext">纯 Fulltext 关键词检索</option>
              </select>
            </div>

            <div className="btn-row" style={{ marginBottom: 14 }}>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent.isComposing &&
                    e.nativeEvent.keyCode !== 229
                  ) {
                    e.preventDefault();
                    void ai.searchRag(searchQuery, searchMode);
                  }
                }}
                placeholder="输入检索问题（Enter 检索）..."
                style={{ flex: 1 }}
              />
              <button
                className="btn primary"
                onClick={() => void ai.searchRag(searchQuery, searchMode)}
              >
                <Search size={14} /> 检索
              </button>
            </div>

            {ai.searchHits.length > 0 ? (
              ai.searchHits.map((hit) => (
                <div key={hit.id} className="hit-card">
                  <div className="hit-meta">
                    <span>
                      {hit.title} · Chunk #{hit.chunkIndex}
                    </span>
                    <span className="mono">score: {hit.score}</span>
                  </div>
                  <div style={{ fontSize: 13 }}>{hit.content}</div>
                </div>
              ))
            ) : (
              <p className="muted">暂无检索结果。请先入库示例文档后点击「检索」。</p>
            )}
          </section>
        </div>
      )}

      {activeTab === 'hybrid' && (
        <div className="grid-2">
          <section className="card">
            <div className="card-title">
              <span>端侧 WebLLM 与混合路由策略</span>
            </div>

            <div className="form-group">
              <label className="form-label">
                本地 WebLLM 模型（已自动过滤出低显存轻量模型，权重源：{ai.mirrorPreset === 'modelscope' ? 'ModelScope 魔搭国内直连 + GitHub WASM 加速' : ai.remoteHost}）
              </label>
              <select
                value={ai.llmModelId}
                onChange={(e) => ai.setLlmModelId(e.target.value)}
              >
                {ai.webllmModels.map((m) => (
                  <option key={m.model_id} value={m.model_id}>
                    {m.model_id} (~{m.vram_required_MB ?? '?'} MB VRAM)
                  </option>
                ))}
              </select>
            </div>

            <div className="btn-row" style={{ marginBottom: 12 }}>
              <button
                className="btn primary"
                disabled={ai.llmLoading}
                onClick={() => void ai.initLlm()}
              >
                {ai.llmLoading ? '正在加载 WebLLM...' : '加载本地 WebLLM 模型'}
              </button>
              <button
                className="btn danger"
                disabled={!ai.llmReadyModel}
                onClick={() => void ai.unloadLlm()}
              >
                卸载并释放 VRAM
              </button>
            </div>

            {ai.llmProgress && (
              <div style={{ marginBottom: 12 }}>
                <div className="muted" style={{ marginBottom: 4 }}>
                  {ai.llmProgress.text ?? `${ai.llmProgress.progress ?? 0}%`}
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${ai.llmProgress.progress ?? 0}%` }}
                  />
                </div>
              </div>
            )}

            {ai.llmError && (
              <div className="pill err" style={{ marginBottom: 12, borderRadius: 8, padding: '8px 10px' }}>
                {ai.llmError}
              </div>
            )}

            <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '14px 0' }} />

            <div className="form-group">
              <label className="form-label">混合推理路由策略（Hybrid Router）</label>
              <select
                value={ai.routePolicy}
                onChange={(e) => ai.setRoutePolicy(e.target.value as RoutePolicy)}
              >
                <option value="auto">
                  auto（含 [隐私]/密钥/手机号自动留本地，不支持 WebGPU 或未加载本地模型自动走云端）
                </option>
                <option value="force-local">force-local（强制本地 WebGPU）</option>
                <option value="force-cloud">force-cloud（强制云端 OpenAI 兼容接口）</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">云端兜底 API（OpenAI 兼容格式，可选）</label>
              <div className="btn-row" style={{ marginBottom: 6 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() =>
                    ai.setCloudConfig({
                      baseUrl: `${window.location.origin}/api/mock-cloud/v1`,
                      model: 'mock-cloud-qwen-plus',
                      apiKey: 'mock-local-dev',
                    })
                  }
                >
                  填入本地模拟云端网关（免 Key 测分流）
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() =>
                    ai.setCloudConfig({
                      ...ai.cloudConfig,
                      baseUrl: 'https://api.deepseek.com/v1',
                      model: 'deepseek-chat',
                    })
                  }
                >
                  DeepSeek 模板
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() =>
                    ai.setCloudConfig({
                      ...ai.cloudConfig,
                      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
                      model: 'qwen-plus',
                    })
                  }
                >
                  通义千问模板
                </button>
              </div>
              <input
                type="text"
                value={ai.cloudConfig.baseUrl}
                onChange={(e) =>
                  ai.setCloudConfig({ ...ai.cloudConfig, baseUrl: e.target.value })
                }
                placeholder="https://api.deepseek.com/v1"
                style={{ marginBottom: 6 }}
              />
              <input
                type="text"
                value={ai.cloudConfig.model}
                onChange={(e) =>
                  ai.setCloudConfig({ ...ai.cloudConfig, model: e.target.value })
                }
                placeholder="模型名，如 deepseek-chat / qwen-plus"
                style={{ marginBottom: 6 }}
              />
              <input
                type="password"
                value={ai.cloudConfig.apiKey}
                onChange={(e) =>
                  ai.setCloudConfig({ ...ai.cloudConfig, apiKey: e.target.value })
                }
                placeholder="API Key（仅保存在当前内存会话中）"
              />
            </div>

            <div className="hit-card">
              <div className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={14} color="#10b981" />
                隐私触发器验证提示
              </div>
              <div className="muted">
                输入中带 <code>[隐私]</code>、<code>[保密]</code>、手机号或 <code>sk-...</code> 密钥模式时，auto 策略会优先锁死在本地 WebGPU 执行。
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-title">
              <span>端云混合对话 + Benchmark 实时观测</span>
              <label className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={useRagContext}
                  onChange={(e) => setUseRagContext(e.target.checked)}
                />
                挂载本地 RAG 检索上下文（{ai.ragStats.chunkCount} chunks）
              </label>
            </div>

            <div className="chat-box" ref={chatBoxRef}>
              {ai.chatTurns.length === 0 ? (
                <div className="muted">
                  加载任意端侧 WebLLM 模型或填入云端 API Key 后即可开始对话，每条回复会自动记录路由原因、TTFT 首字延迟和 tokens/s。
                </div>
              ) : (
                ai.chatTurns.map((turn) => (
                  <div key={turn.id} className={`msg ${turn.role}`}>
                    {turn.routeDecision && (
                      <div style={{ marginBottom: 6, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <span
                          className={`pill ${
                            turn.routeDecision.target === 'local-webgpu' ? 'ok' : 'info'
                          }`}
                        >
                          {turn.routeDecision.target}
                        </span>
                        <span className="muted">{turn.routeDecision.reason}</span>
                      </div>
                    )}

                    <div>{turn.content || (turn.role === 'assistant' ? '思考生成中...' : '')}</div>

                    {turn.metrics && (
                      <div className="muted mono" style={{ marginTop: 8, fontSize: 11 }}>
                        model={turn.metrics.model} · TTFT={turn.metrics.ttftMs ?? '-'}ms ·
                        total={turn.metrics.totalMs}ms · speed={turn.metrics.tokensPerSec ?? '-'}{' '}
                        tok/s
                      </div>
                    )}

                    {turn.citations && turn.citations.length > 0 && (
                      <div className="muted" style={{ marginTop: 6, fontSize: 11 }}>
                        引用本地片段：
                        {turn.citations
                          .map((c) => `${c.title}#${c.chunkIndex}(${c.score})`)
                          .join(' | ')}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="form-group">
              <textarea
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={handleChatKeyDown}
                placeholder="输入问题...（Enter 发送，Shift + Enter 换行）"
              />
            </div>

            <div className="btn-row">
              <button
                className="btn primary"
                disabled={ai.streaming || !chatInput.trim()}
                onClick={handleSendChat}
              >
                <Send size={14} /> 发送
              </button>
              {ai.streaming && (
                <button className="btn danger" onClick={ai.abortGeneration}>
                  <Square size={14} /> 中断生成
                </button>
              )}
              <button
                className="btn"
                disabled={ai.streaming || ai.chatTurns.length === 0}
                onClick={() => ai.setChatTurns([])}
              >
                清空对话
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
