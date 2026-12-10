import { Trash2 } from 'lucide-react';
import { EMBEDDING_PRESETS, type LocalAIController } from '../../hooks/useLocalAI';
import { formatBytes } from '../../kit/modelCache';
import type { MirrorPreset } from '../../kit/types';

interface MirrorAndCacheCardProps {
  ai: LocalAIController;
}

export function MirrorAndCacheCard({ ai }: MirrorAndCacheCardProps) {
  return (
    <section className="card">
      <div className="card-title">
        <span>镜像源与 Embedding 引擎初始化</span>
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="mirror-select">
          模型权重下载源（国内推荐 ModelScope 或自建 OSS）
        </label>
        <select
          id="mirror-select"
          value={ai.mirrorPreset}
          onChange={(e) => ai.setMirrorPreset(e.target.value as MirrorPreset)}
        >
          <option value="modelscope">ModelScope 魔搭（国内直连 · 推荐）</option>
          <option value="hf-mirror">
            HF-Mirror（https://hf-mirror.com，当前会 308 跳回官方源）
          </option>
          <option value="huggingface">Hugging Face 官方源（https://huggingface.co）</option>
          <option value="custom">自定义 OSS / CDN 地址</option>
        </select>
      </div>

      {ai.mirrorPreset === 'custom' && (
        <div className="form-group">
          <label className="form-label" htmlFor="custom-mirror-input">
            自定义镜像基地址
          </label>
          <input
            id="custom-mirror-input"
            type="url"
            value={ai.customMirrorHost}
            onChange={(e) => ai.setCustomMirrorHost(e.target.value)}
            placeholder="https://cdn.your-company.com/hf-models"
          />
        </div>
      )}

      <div className="form-group">
        <label className="form-label" htmlFor="embedding-model-select">
          Embedding 轻量模型
        </label>
        <select
          id="embedding-model-select"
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
        <label className="form-label" htmlFor="embedding-device-select">
          执行后端策略
        </label>
        <select
          id="embedding-device-select"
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

      <div className="btn-row" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="btn primary"
          disabled={ai.embeddingLoading}
          onClick={() => void ai.initEmbedding()}
        >
          {ai.embeddingLoading ? '正在加载模型…' : '加载 Embedding 模型'}
        </button>
        <button
          type="button"
          className="btn danger"
          disabled={!ai.embeddingInfo}
          onClick={() => void ai.disposeEmbedding()}
        >
          释放模型显存
        </button>
      </div>

      {ai.embeddingProgress && (
        <div className="progress-block">
          <div className="progress-meta">
            <span>
              {ai.embeddingProgress.text ?? ai.embeddingProgress.status}{' '}
              {ai.embeddingProgress.file ? `· ${ai.embeddingProgress.file}` : ''}
            </span>
            <span className="mono">
              {ai.embeddingProgress.progress !== undefined
                ? `${ai.embeddingProgress.progress.toFixed(1)}%`
                : ''}
              {ai.embeddingProgress.loaded !== undefined
                ? ` · ${formatBytes(ai.embeddingProgress.loaded)}`
                : ''}
            </span>
          </div>
          {ai.embeddingProgress.progress !== undefined && (
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${ai.embeddingProgress.progress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {ai.embeddingInfo && (
        <div className="kv-list" style={{ marginBottom: 12 }}>
          <div className="kv-row">
            <span className="kv-key">实际激活后端</span>
            <span className="state-tag ok">{ai.embeddingInfo.activeDevice}</span>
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
        <div className="callout err" role="alert">
          {ai.embeddingError}
        </div>
      )}

      {ai.embeddingInfo?.indexNotice && ai.ragStats.chunkCount === 0 && (
        <div className="callout info">{ai.embeddingInfo.indexNotice}</div>
      )}

      <hr className="section-divider" />

      <div className="card-subtitle">
        <span>Cache API & OPFS 本地模型缓存</span>
        <div className="btn-row">
          <button type="button" className="btn btn-sm" onClick={() => void ai.refreshCaches()}>
            刷新
          </button>
          <button
            type="button"
            className="btn btn-sm danger"
            disabled={ai.embeddingLoading || ai.llmLoading}
            onClick={() => void ai.clearCaches()}
          >
            <Trash2 size={13} /> 清理模型缓存
          </button>
        </div>
      </div>

      {ai.cacheMessage && (
        <div role="status" className="callout info">
          {ai.cacheMessage}
        </div>
      )}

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
            <div className="tag-list">
              {ai.cacheStats.cacheNames.length > 0 ? (
                ai.cacheStats.cacheNames.map((c) => (
                  <span key={c.name} className="code-tag">
                    {c.name} ({c.entriesCount})
                  </span>
                ))
              ) : (
                <span className="muted">空</span>
              )}
            </div>
          </div>
          <div className="kv-row">
            <span className="kv-key">OPFS 沙箱文件</span>
            <span className="kv-val">
              {ai.cacheStats.opfsFiles.length > 0
                ? `${ai.cacheStats.opfsFiles.length} 个（${formatBytes(
                    ai.cacheStats.opfsFiles.reduce((acc, f) => acc + f.sizeBytes, 0)
                  )}）`
                : '空'}
            </span>
          </div>
        </div>
      ) : (
        <p className="muted">读取缓存中…</p>
      )}
    </section>
  );
}
