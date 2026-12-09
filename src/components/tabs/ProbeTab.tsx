import type { LocalAIController } from '../../hooks/useLocalAI';
import { HardwareProbeCard } from '../probe/HardwareProbeCard';
import { MirrorAndCacheCard } from '../probe/MirrorAndCacheCard';

interface ProbeTabProps {
  ai: LocalAIController;
}

export function ProbeTab({ ai }: ProbeTabProps) {
  return (
    <div className="grid-2">
      <HardwareProbeCard
        capabilities={ai.capabilities}
        onRefresh={() => void ai.refreshProbe()}
      />
      <MirrorAndCacheCard ai={ai} />
    </div>
  );
}
