import type { StatusStep } from '../../api/applicationTypes';
import { statusLabel } from '../../utils/applicationStatus';
import { stateIcon, stateTone } from './stateLook';

/** Where an application stands. */
export function StatusPill({ status }: { status: Pick<StatusStep, 'stage' | 'state'> }) {
  const Icon = stateIcon(status);
  return (
    <span
      className={`inline-flex cursor-text select-text items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stateTone(status)}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
      {statusLabel(status)}
    </span>
  );
}
