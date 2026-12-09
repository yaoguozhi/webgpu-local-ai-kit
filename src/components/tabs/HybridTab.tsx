import type { LocalAIController } from '../../hooks/useLocalAI';
import { HybridChatPanel } from '../hybrid/HybridChatPanel';
import { HybridConfigCard } from '../hybrid/HybridConfigCard';

interface HybridTabProps {
  ai: LocalAIController;
}

export function HybridTab({ ai }: HybridTabProps) {
  return (
    <div className="grid-2">
      <HybridConfigCard ai={ai} />
      <HybridChatPanel ai={ai} />
    </div>
  );
}
