import type { StatusStep } from '../../api/applicationTypes';
import { statusLabel } from '../../utils/applicationStatus';
import { stateIcon, stateTone } from './stateLook';

interface StatusPillProps {
  status: Pick<StatusStep, 'stage' | 'state'>;
  /** The steps before it, when they are known. */
  before?: readonly StatusStep[];
}

/** Where an application stands. */
export function StatusPill({ status, before }: StatusPillProps) {
  const Icon = stateIcon(status);
  return (
    <span
      className={`inline-flex cursor-text select-text items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stateTone(status)}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
      {statusLabel(status, before)}
    </span>
  );
}
