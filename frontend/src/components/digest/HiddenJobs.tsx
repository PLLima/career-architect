import type { Digest } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { smallButtonClass } from '../ui/dialogButtons';
import { REASON_LABELS } from './jobTexts';
import { type WishPart, partOfReason } from './wishParts';

interface HiddenJobsProps extends Pick<Digest, 'hidden' | 'not_kept'> {
  /** Opens what the person looks for at one part of it. */
  onChange: (part: WishPart) => void;
}

/** Says how many of the found jobs a detail hides, and leads to where it can be changed. */
export function HiddenJobs({ hidden, not_kept: notKept, onChange }: HiddenJobsProps) {
  const total = hidden.reduce((sum, { count }) => sum + count, 0);
  if (total === 0 && notKept === 0) {
    return null;
  }
  return (
    <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-elevated/60 px-3.5 py-2.5 text-xs text-text-secondary">
      {total > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <p className="cursor-text select-text">
            {countOf(total, 'found job')} {total === 1 ? 'is' : 'are'} hidden by a detail of what
            you look for:
          </p>
          <ul aria-label="Change what hides jobs" className="flex flex-wrap gap-1.5">
            {hidden
              .filter(({ count }) => count > 0)
              .map(({ why, count }) => (
                <li key={why}>
                  <button
                    type="button"
                    onClick={() => onChange(partOfReason(why))}
                    className={smallButtonClass}
                  >
                    {REASON_LABELS[why]}
                    <span className="font-semibold tabular-nums text-text-primary">
                      {count.toLocaleString('en-US')}
                    </span>
                    <span className="sr-only">{count === 1 ? 'job' : 'jobs'}, change it</span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
      {notKept > 0 && (
        <p className="cursor-text select-text">
          {countOf(notKept, 'more job')} {notKept === 1 ? 'was' : 'were'} found, but not kept,
          because there are too many. The more precisely you say what you look for, the fewer are
          left out.
        </p>
      )}
    </div>
  );
}
