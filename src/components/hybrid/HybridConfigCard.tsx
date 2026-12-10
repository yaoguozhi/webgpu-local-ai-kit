import { ShieldCheck } from 'lucide-react';
import type { LocalAIController } from '../../hooks/useLocalAI';
import type { RoutePolicy } from '../../kit/types';

interface HybridConfigCardProps {
  ai: LocalAIController;
}

export function HybridConfigCard({ ai }: HybridConfigCardProps) {
  return (
    <section className="card">
      <div className="card-title">
        <span>端侧 WebLLM 与混合路由策略</span>
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="webllm-model-select">
          本地 WebLLM 模型（权重源：
          {ai.mirrorPreset === 'modelscope'
            ? 'ModelScope 国内直连 + GitHub WASM 加速'
            : ai.remoteHost}
          ）
        </label>
        <select
          id="webllm-model-select"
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

      <div className="btn-row" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="btn primary"
          disabled={ai.llmLoading}
          onClick={() => void ai.initLlm()}
        >
          {ai.llmLoading ? '正在加载 WebLLM…' : '加载本地 WebLLM 模型'}
        </button>
        <button
          type="button"
          className="btn danger"
          disabled={!ai.llmReadyModel}
          onClick={() => void ai.unloadLlm()}
        >
          卸载并释放 VRAM
        </button>
      </div>

      {ai.llmProgress && (
        <div className="progress-block">
          <div className="progress-meta">
            <span>{ai.llmProgress.text ?? '正在初始化本地模型…'}</span>
            <span className="mono">{ai.llmProgress.progress ?? 0}%</span>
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
        <div className="callout err" role="alert">
          {ai.llmError}
        </div>
      )}

      <hr className="section-divider" />

      <div className="form-group">
        <label className="form-label" htmlFor="route-policy-select">
          混合推理路由策略（Hybrid Router）
        </label>
        <select
          id="route-policy-select"
          value={ai.routePolicy}
          onChange={(e) => ai.setRoutePolicy(e.target.value as RoutePolicy)}
        >
          <option value="auto">
            auto（敏感信息自动留本地，无显卡或未加载本地模型自动分流云端）
          </option>
          <option value="force-local">force-local（强制本地 WebGPU 推理）</option>
          <option value="force-cloud">force-cloud（强制云端 OpenAI 兼容接口）</option>
        </select>
      </div>

      <div className="form-group">
        <div className="form-label">云端兜底 API（OpenAI 兼容格式，可选快捷填充）</div>
        <div className="chip-row" style={{ marginBottom: 4 }}>
          <button
            type="button"
            className="chip-btn"
            onClick={() =>
              ai.setCloudConfig({
                baseUrl: `${window.location.origin}/api/mock-cloud/v1`,
                model: 'mock-cloud-qwen-plus',
                apiKey: 'mock-local-dev',
              })
            }
          >
            本地模拟网关（免 Key 测分流）
          </button>
          <button
            type="button"
            className="chip-btn"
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
            className="chip-btn"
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

        <div className="input-stack">
          <input
            aria-label="云端接口 Base URL"
            type="text"
            value={ai.cloudConfig.baseUrl}
            onChange={(e) => ai.setCloudConfig({ ...ai.cloudConfig, baseUrl: e.target.value })}
            placeholder="https://api.deepseek.com/v1"
          />
          <input
            aria-label="云端模型名称"
            type="text"
            value={ai.cloudConfig.model}
            onChange={(e) => ai.setCloudConfig({ ...ai.cloudConfig, model: e.target.value })}
            placeholder="模型名，如 deepseek-chat / qwen-plus"
          />
          <input
            aria-label="云端 API Key"
            type="password"
            value={ai.cloudConfig.apiKey}
            onChange={(e) => ai.setCloudConfig({ ...ai.cloudConfig, apiKey: e.target.value })}
            placeholder="API Key（仅保存在当前内存会话中）"
          />
        </div>
      </div>

      <div className="callout">
        <div className="callout-title">
          <ShieldCheck size={14} color="#10b981" />
          隐私触发与防泄漏保护
        </div>
        <div className="muted">
          当前问题、最近两轮已完成问答或召回片段含 <code>[隐私]</code>、<code>[保密]</code>、手机号或{' '}
          <code>sk-...</code> 密钥时，只允许本地推理；强制云端或本地未加载时将直接拦截请求。
        </div>
      </div>
    </section>
  );
}
