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
        <button type="button" className="btn btn-sm" onClick={onRefresh}>
          <RefreshCw size={13} /> 重新探测
        </button>
      </div>

      {capabilities ? (
        <>
          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">WebGPU 硬件加速</span>
              <span className={`state-tag ${capabilities.webgpuSupported ? 'ok' : 'err'}`}>
                {capabilities.webgpuSupported ? '支持' : '不支持'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">shader-f16 半精度扩展</span>
              <span className={`state-tag ${capabilities.shaderF16Supported ? 'ok' : 'warn'}`}>
                {capabilities.shaderF16Supported ? '支持' : '不支持（回退 fp32）'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">WASM SIMD 降级能力</span>
              <span className={`state-tag ${capabilities.wasmSimdSupported ? 'ok' : 'err'}`}>
                {capabilities.wasmSimdSupported ? '支持' : '不支持'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">COOP / COEP 跨源隔离</span>
              <span className={`state-tag ${capabilities.crossOriginIsolated ? 'ok' : 'warn'}`}>
                {capabilities.crossOriginIsolated ? '已开启' : '未开启'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">GPU 适配器架构</span>
              <span className="kv-val">
                {capabilities.adapterInfo
                  ? [
                      capabilities.adapterInfo.vendor,
                      capabilities.adapterInfo.architecture,
                      capabilities.adapterInfo.description,
                    ]
                      .filter(Boolean)
                      .join(' / ') || '已获取（浏览器隐私脱敏）'
                  : '无可用适配器'}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">最大缓冲区 / Storage 上限</span>
              <span className="kv-val">
                {capabilities.limits
                  ? `${capabilities.limits.maxBufferSizeMB ?? '-'} MB / ${capabilities.limits.maxStorageBufferBindingSizeMB ?? '-'} MB`
                  : '-'}
              </span>
            </div>
          </div>

          {capabilities.notes.length > 0 && (
            <div className="callout warn" style={{ marginTop: 14 }}>
              <div className="callout-title">诊断与降级建议</div>
              {capabilities.notes.map((note, idx) => (
                <div key={idx}>• {note}</div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="empty-well">正在探测当前浏览器硬件能力…</div>
      )}
    </section>
  );
}
