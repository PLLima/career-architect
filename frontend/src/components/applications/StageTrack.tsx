import type { Application } from '../../api/applicationTypes';
import { STAGE_LABELS } from '../../utils/applicationStatus';
import { type TrackedStage, stageTrack } from '../../utils/stageTrack';
import { STAGE_ICONS } from './stageLook';
import { TONES } from '../ui/tones';
import { stateTone } from './stateLook';

const AHEAD_CLASS = 'border-border-subtle text-text-muted';
const LOOK_CLASS: Record<Exclude<TrackedStage['look'], 'current'>, string> = {
  passed: 'border-text-muted bg-surface-elevated text-text-secondary',
  received: 'border-dashed border-text-muted bg-surface-elevated text-text-secondary',
  skipped: AHEAD_CLASS,
  coming: AHEAD_CLASS,
};
/** Without the room for every name, only the one of the current stage is shown. */
const NAME_CLASS = {
  five: { other: 'sr-only @xs:not-sr-only', first: 'self-start @xs:self-auto' },
  six: { other: 'sr-only @md:not-sr-only', first: 'self-start @md:self-auto' },
};

interface StageTrackProps {
  application: Pick<Application, 'status' | 'history' | 'stage_order'>;
}

/** How far an application got, in the order it really happened. */
export function StageTrack({ application }: StageTrackProps) {
  const { status, history, stage_order: order } = application;
  const row = stageTrack(history.length > 0 ? history : [status], order);
  const reached = row.findIndex(({ look }) => look === 'current');
  const nameClass = NAME_CLASS[row.length > 5 ? 'six' : 'five'];
  return (
    <ol aria-label="Stages" className="isolate flex items-start">
      {row.map(({ stage, look }, index) => {
        const Icon = STAGE_ICONS[stage];
        const isCurrent = look === 'current';
        return (
          <li
            key={stage}
            aria-current={isCurrent ? 'step' : undefined}
            className="relative flex min-w-0 flex-1 flex-col items-center gap-1 text-center"
          >
            {index > 0 && (
              <span
                aria-hidden="true"
                className={`absolute right-1/2 top-3 h-px w-full ${
                  index <= reached ? 'bg-text-muted' : 'bg-border-subtle'
                }`}
              />
            )}
            {/* Above the lines on both sides, with a background they do not shine through. */}
            <span className="relative z-1 rounded-full bg-surface-panel">
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full border ${
                  isCurrent ? TONES[stateTone(status)].pill : LOOK_CLASS[look]
                }`}
              >
                <Icon aria-hidden="true" className="h-3 w-3" />
              </span>
            </span>
            <span
              className={`cursor-text select-text text-[11px] leading-tight ${
                isCurrent
                  ? `whitespace-nowrap font-semibold text-text-primary ${index === 0 ? nameClass.first : ''}`
                  : `text-text-muted ${nameClass.other}`
              }`}
            >
              {STAGE_LABELS[stage]}
              {look === 'passed' && <span className="sr-only"> (passed)</span>}
              {look === 'received' && (
                <>
                  <span className="sr-only"> (received, not final)</span>
                  <span aria-hidden="true" className="block">
                    not final
                  </span>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
