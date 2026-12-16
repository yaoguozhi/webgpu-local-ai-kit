import { Suspense, lazy, useState } from 'react';
import { WorkbenchHeader, type ActiveTab } from './components/WorkbenchHeader';
import { ProbeTab } from './components/tabs/ProbeTab';
import { useLocalAI } from './hooks/useLocalAI';

const RagTab = lazy(() =>
  import('./components/tabs/RagTab').then((m) => ({ default: m.RagTab }))
);
const HybridTab = lazy(() =>
  import('./components/tabs/HybridTab').then((m) => ({ default: m.HybridTab }))
);

export default function App() {
  const ai = useLocalAI();
  const [activeTab, setActiveTab] = useState<ActiveTab>('probe');

  return (
    <div className="app-shell">
      <WorkbenchHeader ai={ai} activeTab={activeTab} onTabChange={setActiveTab} />
      {activeTab === 'probe' && <ProbeTab ai={ai} />}
      <Suspense fallback={<div className="empty-well">正在按需加载模块分包…</div>}>
        {activeTab === 'rag' && <RagTab ai={ai} />}
        {activeTab === 'hybrid' && <HybridTab ai={ai} />}
      </Suspense>
    </div>
  );
}
