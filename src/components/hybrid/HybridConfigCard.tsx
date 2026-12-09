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
        <label className="form-label">
          本地 WebLLM 模型（已自动过滤出低显存轻量模型，权重源：
          {ai.mirrorPreset === 'modelscope'
            ? 'ModelScope 魔搭国内直连 + GitHub WASM 加速'
            : ai.remoteHost}
          ）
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
        <div
          className="pill err"
          style={{ marginBottom: 12, borderRadius: 8, padding: '8px 10px' }}
        >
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
          onChange={(e) => ai.setCloudConfig({ ...ai.cloudConfig, baseUrl: e.target.value })}
          placeholder="https://api.deepseek.com/v1"
          style={{ marginBottom: 6 }}
        />
        <input
          type="text"
          value={ai.cloudConfig.model}
          onChange={(e) => ai.setCloudConfig({ ...ai.cloudConfig, model: e.target.value })}
          placeholder="模型名，如 deepseek-chat / qwen-plus"
          style={{ marginBottom: 6 }}
        />
        <input
          type="password"
          value={ai.cloudConfig.apiKey}
          onChange={(e) => ai.setCloudConfig({ ...ai.cloudConfig, apiKey: e.target.value })}
          placeholder="API Key（仅保存在当前内存会话中）"
        />
      </div>

      <div className="hit-card">
        <div className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={14} color="#10b981" />
          隐私触发器验证提示
        </div>
        <div className="muted">
          输入中带 <code>[隐私]</code>、<code>[保密]</code>、手机号或 <code>sk-...</code>{' '}
          密钥模式时，auto 策略会优先锁死在本地 WebGPU 执行。
        </div>
      </div>
    </section>
  );
}
