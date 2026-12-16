import { Clock, RotateCcw, ShieldCheck } from 'lucide-react';
import type { LocalAIController } from '../../hooks/useLocalAI';
import { formatCountdown } from '../../kit/telemetry';
import type { CloudPrivacyMode, RoutePolicy, VramIdleTimeoutSec } from '../../kit/types';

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

      {ai.llmAutoReleaseNotice && (
        <div className="callout warn" role="status">
          <div className="auto-release-banner">
            <span>{ai.llmAutoReleaseNotice}</span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={ai.llmLoading}
              onClick={() => void ai.initLlm()}
            >
              <RotateCcw size={12} /> 立即重载
            </button>
          </div>
        </div>
      )}

      <div className="kv-list" style={{ marginBottom: 14 }}>
        <div className="kv-row">
          <span className="kv-key">WebLLM SDK 分包</span>
          <span className="kv-val">
            {ai.runtimeFootprint.webllmChunkLoaded ? (
              <span className="state-tag ok">已按需动态加载</span>
            ) : (
              <span className="code-tag">首屏已剥离 · 0 KB 预载</span>
            )}
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">LLM Worker / 显存占用</span>
          <span className="kv-val">
            {ai.llmReadyModel ? (
              <span className="state-tag ok">
                活跃 · ~{ai.runtimeFootprint.estimatedVramMB ?? '?'} MB VRAM
              </span>
            ) : (
              <span className="code-tag">休眠 · 0 MB VRAM</span>
            )}
          </span>
        </div>
      </div>

      <div className="form-group">
        <div className="label-row">
          <label className="form-label" htmlFor="vram-idle-select">
            空闲显存自动释放守护（VRAM Idle TTL）
          </label>
          {ai.llmReadyModel && ai.llmIdleRemainingSec !== null && (
            <span className="pill info">
              <Clock size={11} />
              倒计时 {formatCountdown(ai.llmIdleRemainingSec)}
            </span>
          )}
        </div>
        <select
          id="vram-idle-select"
          value={ai.llmIdleTimeoutSec}
          onChange={(e) => ai.setLlmIdleTimeoutSec(Number(e.target.value) as VramIdleTimeoutSec)}
        >
          <option value={300}>空闲 5 分钟自动释放 VRAM &amp; Worker（默认推荐）</option>
          <option value={900}>空闲 15 分钟自动释放 VRAM &amp; Worker</option>
          <option value={1800}>空闲 30 分钟自动释放 VRAM &amp; Worker</option>
          <option value={30}>空闲 30 秒自动释放（快速验证 / 压测演示）</option>
          <option value={0}>关闭自动释放（模型常驻显存）</option>
        </select>
      </div>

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
            auto（本地就绪时优先端侧；无显卡或未加载本地模型自动分流云端）
          </option>
          <option value="force-local">force-local（强制本地 WebGPU 推理）</option>
          <option value="force-cloud">force-cloud（强制云端 OpenAI 兼容接口）</option>
        </select>
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="privacy-mode-select">
          云端敏感数据处理策略（Redact &amp; Restore）
        </label>
        <select
          id="privacy-mode-select"
          value={ai.cloudPrivacyMode}
          onChange={(e) => ai.setCloudPrivacyMode(e.target.value as CloudPrivacyMode)}
        >
          <option value="redact-pii">
            可逆脱敏上云（默认 · 手机号/密钥/邮箱/身份证/内网 IP 变占位符，流式实时还原）
          </option>
          <option value="strict-block">
            严格阻断上云（含任何敏感字段一律禁止发往云端）
          </option>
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
          分级隐私防泄漏策略
        </div>
        <div className="muted">
          • 结构化实体（手机号、身份证、邮箱、<code>sk-...</code> 密钥、内网 IP）：本地未加载时自动替换为{' '}
          <code>{'{{PHONE_1}}'}</code> 等占位符脱敏上云，流式返回时本地无感还原；
          <br />• 整篇密级标记（<code>[隐私]</code> / <code>[保密]</code> / <code>[内网]</code>
          ）：始终禁止上云，仅允许本地 WebGPU 推理。
        </div>
      </div>
    </section>
  );
}
