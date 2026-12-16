import { Cpu, Database, HardDrive, MessageSquare } from 'lucide-react';
import type { LocalAIController } from '../hooks/useLocalAI';
import { formatCountdown } from '../kit/telemetry';

export type ActiveTab = 'probe' | 'rag' | 'hybrid';

interface WorkbenchHeaderProps {
  ai: LocalAIController;
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
}

export function WorkbenchHeader({ ai, activeTab, onTabChange }: WorkbenchHeaderProps) {
  const tierPillClass = !ai.capabilities
    ? 'pill'
    : ai.capabilities.webgpuSupported
      ? 'pill ok'
      : ai.capabilities.wasmSimdSupported
        ? 'pill warn'
        : 'pill err';

  const llmPillClass = ai.llmReadyModel
    ? 'pill ok'
    : ai.llmLoading
      ? 'pill info'
      : ai.llmAutoReleaseNotice
        ? 'pill warn'
        : 'pill';

  const llmPillLabel = ai.llmReadyModel
    ? [
        '已就绪',
        ai.runtimeFootprint.estimatedVramMB
          ? `~${ai.runtimeFootprint.estimatedVramMB}MB`
          : null,
        ai.llmIdleRemainingSec !== null
          ? `空闲释 ${formatCountdown(ai.llmIdleRemainingSec)}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : ai.llmLoading
      ? '加载中…'
      : ai.llmAutoReleaseNotice
        ? '已空闲释显存'
        : '未加载 · 按需分包';

  return (
    <>
      <header className="app-header">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Cpu size={20} />
          </div>
          <div>
            <h1 className="brand-title">WebGPU Local AI Kit</h1>
            <p className="brand-sub">
              浏览器端侧智能与混合推理工作台 · Transformers.js · Orama · WebLLM
            </p>
          </div>
        </div>

        <div className="status-pills" aria-label="引擎实时状态">
          <span className={tierPillClass}>
            <span className="status-dot" />
            算力层：{ai.capabilities?.recommendedTier ?? '探测中...'}
          </span>
          <span className={ai.embeddingInfo ? 'pill ok' : ai.embeddingLoading ? 'pill info' : 'pill'}>
            <span className="status-dot" />
            Embedding：
            {ai.embeddingInfo
              ? `${ai.embeddingInfo.activeDevice} · ${ai.embeddingInfo.dimension}d`
              : ai.embeddingLoading
                ? '加载中…'
                : '未加载'}
          </span>
          <span className={llmPillClass}>
            <span className="status-dot" />
            WebLLM：{llmPillLabel}
          </span>
        </div>
      </header>

      <div className="tabs-bar">
        <nav className="tabs" aria-label="工作台流程阶段">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'probe' ? 'active' : ''}`}
            onClick={() => onTabChange('probe')}
          >
            <span className="step-badge">1</span>
            <HardDrive size={14} />
            硬件探测与模型底座
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'rag' ? 'active' : ''}`}
            onClick={() => onTabChange('rag')}
          >
            <span className="step-badge">2</span>
            <Database size={14} />
            本地 RAG 混合检索实验室
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'hybrid' ? 'active' : ''}`}
            onClick={() => onTabChange('hybrid')}
          >
            <span className="step-badge">3</span>
            <MessageSquare size={14} />
            端侧生成与端云混合路由
          </button>
        </nav>
      </div>
    </>
  );
}
