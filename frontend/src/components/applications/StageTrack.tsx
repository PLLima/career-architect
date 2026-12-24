import { FileText, Handshake, ListChecks, type LucideIcon, MessagesSquare, Send } from 'lucide-react';
import type { Stage, StatusStep } from '../../api/applicationTypes';
import { STAGES, STAGE_LABELS } from '../../utils/applicationStatus';
import { stateTone } from './stateLook';

const STAGE_ICONS: Record<Stage, LucideIcon> = {
  preparation: FileText,
  documents: Send,
  assessment: ListChecks,
  interview: MessagesSquare,
  offer: Handshake,
};

interface StageTrackProps {
  status: Pick<StatusStep, 'stage' | 'state'>;
  /** Some applications skip a stage: only those they went through are marked. */
  history: readonly Pick<StatusStep, 'stage'>[];
}

/** How far an application got, from the preparation to the offer. */
export function StageTrack({ status, history }: StageTrackProps) {
  const reached = STAGES.indexOf(status.stage);
  return (
    <ol aria-label="Stages" className="flex items-start">
      {STAGES.map((stage, index) => {
        const Icon = STAGE_ICONS[stage];
        const isCurrent = index === reached;
        const isPassed = index < reached && history.some((step) => step.stage === stage);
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
            {/* Its own background keeps the line from shining through. */}
            <span className="relative rounded-full bg-surface-panel">
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full border ${
                  isCurrent
                    ? stateTone(status)
                    : isPassed
                      ? 'border-text-muted bg-surface-elevated text-text-secondary'
                      : 'border-border-subtle text-text-muted'
                }`}
              >
                <Icon aria-hidden="true" className="h-3 w-3" />
              </span>
            </span>
            <span
              className={`cursor-text select-text text-[11px] leading-tight wrap-anywhere ${
                isCurrent ? 'font-semibold text-text-primary' : 'text-text-muted'
              }`}
            >
              {STAGE_LABELS[stage]}
              {isPassed && <span className="sr-only"> (passed)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
