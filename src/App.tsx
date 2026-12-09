import { useState } from 'react';
import { WorkbenchHeader, type ActiveTab } from './components/WorkbenchHeader';
import { HybridTab } from './components/tabs/HybridTab';
import { ProbeTab } from './components/tabs/ProbeTab';
import { RagTab } from './components/tabs/RagTab';
import { useLocalAI } from './hooks/useLocalAI';

export default function App() {
  const ai = useLocalAI();
  const [activeTab, setActiveTab] = useState<ActiveTab>('probe');

  return (
    <div className="app-shell">
      <WorkbenchHeader ai={ai} activeTab={activeTab} onTabChange={setActiveTab} />
      {activeTab === 'probe' && <ProbeTab ai={ai} />}
      {activeTab === 'rag' && <RagTab ai={ai} />}
      {activeTab === 'hybrid' && <HybridTab ai={ai} />}
    </div>
  );
}
