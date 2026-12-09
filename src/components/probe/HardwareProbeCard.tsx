import { RefreshCw } from 'lucide-react';
import type { HardwareCapabilities } from '../../kit/types';

interface HardwareProbeCardProps {
  capabilities: HardwareCapabilities | null;
  onRefresh: () => void;
}

export function HardwareProbeCard({ capabilities, onRefresh }: HardwareProbeCardProps) {
  return (
    <section className="card">
      <div className="card-title">
        <span>WebGPU & 运行时能力探测</span>
        <button className="btn" onClick={onRefresh}>
          <RefreshCw size={14} /> 重新探测
        </button>
      </div>

      {capabilities ? (
        <>
          <div className="kv-list" style={{ marginBottom: 12 }}>
            <div className="kv-row">
              <span className="kv-key">WebGPU 支持</span>
              <span className="kv-val">{capabilities.webgpuSupported ? '✅ 支持' : '❌ 不支持'}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">shader-f16 半精度扩展</span>
              <span className="kv-val">
                {capabilities.shaderF16Supported ? '✅ 支持' : '⚠️ 不支持'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">WASM SIMD 降级能力</span>
              <span className="kv-val">
                {capabilities.wasmSimdSupported ? '✅ 支持' : '❌ 不支持'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">COOP / COEP 隔离</span>
              <span className="kv-val">
                {capabilities.crossOriginIsolated ? '✅ 已开启' : '⚠️ 未开启'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">GPU 适配器</span>
              <span className="kv-val">
                {capabilities.adapterInfo
                  ? [
                      capabilities.adapterInfo.vendor,
                      capabilities.adapterInfo.architecture,
                      capabilities.adapterInfo.description,
                    ]
                      .filter(Boolean)
                      .join(' / ') || '已获取（浏览器隐私脱敏）'
                  : '无'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">maxBufferSize / Storage</span>
              <span className="kv-val">
                {capabilities.limits
                  ? `${capabilities.limits.maxBufferSizeMB ?? '-'} MB / ${capabilities.limits.maxStorageBufferBindingSizeMB ?? '-'} MB`
                  : '-'}
              </span>
            </div>
          </div>

          {capabilities.notes.length > 0 && (
            <div className="hit-card">
              <div className="form-label" style={{ marginBottom: 4 }}>
                诊断与降级建议
              </div>
              {capabilities.notes.map((note, idx) => (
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
  );
}
