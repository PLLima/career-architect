import type { StatusStep } from '../../api/applicationTypes';
import { stepLabel } from '../../utils/applicationStatus';
import { TONES } from '../ui/tones';
import { stateIcon, stateTone } from './stateLook';

/** Every step of an application, the oldest first, with its day and note. */
export function HistoryTimeline({ history }: { history: readonly StatusStep[] }) {
  return (
    <ol>
      {history.map((step, index) => {
        const Icon = stateIcon(step);
        const isLast = index === history.length - 1;
        return (
          // Steps have no ID, and their position is what they are.
          <li key={index} className="relative flex gap-2.5 pb-3 last:pb-0">
            {!isLast && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-[11px] top-6 w-px bg-border-subtle"
              />
            )}
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${TONES[stateTone(step)].pill}`}
            >
              <Icon aria-hidden="true" className="h-3 w-3" />
            </span>
            <span className="min-w-0 cursor-text select-text pt-0.5 text-xs text-text-secondary">
              <span className={`block ${isLast ? 'font-semibold' : 'font-medium'} text-text-primary`}>
                {stepLabel(history, index)}
              </span>
              <span className="block text-[11px] tabular-nums text-text-muted">
                {step.date || 'Day not known'}
              </span>
              {step.note && (
                <span className="mt-1 block whitespace-pre-wrap leading-relaxed wrap-anywhere">
                  {step.note}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
