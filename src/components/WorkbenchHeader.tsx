import { Activity, Cpu, Database, HardDrive, MessageSquare } from 'lucide-react';
import type { LocalAIController } from '../hooks/useLocalAI';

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

  return (
    <>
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
            Embedding：
            {ai.embeddingInfo
              ? `${ai.embeddingInfo.activeDevice} (${ai.embeddingInfo.dimension}d)`
              : '未加载'}
          </span>
          <span className={ai.llmReadyModel ? 'pill ok' : 'pill'}>
            WebLLM：{ai.llmReadyModel ? '已就绪' : '未加载'}
          </span>
        </div>
      </header>

      <nav className="tabs">
        <button
          className={`tab-btn ${activeTab === 'probe' ? 'active' : ''}`}
          onClick={() => onTabChange('probe')}
        >
          <HardDrive size={15} />
          1. 硬件探测与镜像 / 缓存底座
        </button>
        <button
          className={`tab-btn ${activeTab === 'rag' ? 'active' : ''}`}
          onClick={() => onTabChange('rag')}
        >
          <Database size={15} />
          2. 本地 RAG 混合检索实验室
        </button>
        <button
          className={`tab-btn ${activeTab === 'hybrid' ? 'active' : ''}`}
          onClick={() => onTabChange('hybrid')}
        >
          <MessageSquare size={15} />
          3. 端侧生成与端云混合路由
        </button>
      </nav>
    </>
  );
}
