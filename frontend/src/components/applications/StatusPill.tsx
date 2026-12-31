import type { StatusStep } from '../../api/applicationTypes';
import { statusLabel } from '../../utils/applicationStatus';
import { Pill } from '../ui/Pill';
import { stateIcon, stateTone } from './stateLook';

interface StatusPillProps {
  status: Pick<StatusStep, 'stage' | 'state'>;
  /** The steps before it, when they are known. */
  before?: readonly StatusStep[];
}

/** Where an application stands. */
export function StatusPill({ status, before }: StatusPillProps) {
  return (
    <Pill icon={stateIcon(status)} tone={stateTone(status)}>
      {statusLabel(status, before)}
    </Pill>
  );
}
