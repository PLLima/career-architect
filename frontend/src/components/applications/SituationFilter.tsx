import type { Application } from '../../api/applicationTypes';
import { SITUATION_LABELS, type Situation, situationOf } from '../../utils/applicationStatus';

const DOT_CLASS: Record<Situation, string> = {
  mine: 'bg-amber-500',
  theirs: 'bg-sky-500',
  closed: 'bg-text-muted',
};
const SITUATIONS = Object.keys(SITUATION_LABELS) as Situation[];

interface SituationFilterProps {
  applications: readonly Application[];
  /** The situation that is shown, or "" for all of them. */
  value: string;
  onChange: (value: Situation | '') => void;
}

/** How many applications are in each situation; pressing one shows only those. */
export function SituationFilter({ applications, value, onChange }: SituationFilterProps) {
  const countOfSituation = (situation: Situation) =>
    applications.filter(({ status }) => situationOf(status) === situation).length;
  const tiles = [
    { situation: '' as const, label: 'All applications', count: applications.length },
    ...SITUATIONS.map((situation) => ({
      situation,
      label: SITUATION_LABELS[situation],
      count: countOfSituation(situation),
    })),
  ];

  return (
    <div className="@container">
      <div
        role="group"
        aria-label="Show applications by situation"
        className="grid grid-cols-2 gap-2 @xl:grid-cols-4"
      >
        {tiles.map(({ situation, label, count }) => {
          const isShown = value === situation;
          return (
            <button
              key={label}
              type="button"
              aria-pressed={isShown}
              onClick={() => onChange(isShown ? '' : situation)}
              className={`flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition ${
                isShown
                  ? 'border-accent bg-accent/10'
                  : 'border-border-subtle bg-surface-panel hover:border-accent/50'
              }`}
            >
              <span className="text-lg font-semibold leading-tight tabular-nums text-text-primary">
                {count}
              </span>
              <span className="flex items-center gap-1.5 text-[11px] leading-tight text-text-secondary">
                {situation && (
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[situation]}`}
                  />
                )}
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
