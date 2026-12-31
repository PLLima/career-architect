import { BadgeCheck, CircleAlert } from 'lucide-react';
import type { ListCheck } from '../../api/digestTypes';
import { countOfJobs } from '../../utils/pastedLinks';

const LINE_CLASS = 'cursor-text select-text text-xs leading-relaxed wrap-anywhere';

/** How much of the list a look can read. */
function describePart({ total, read, is_whole: isWhole, is_newest: isNewest }: ListCheck): string {
  if (total === 0 && read === 0) {
    return 'The list has no open job at the moment.';
  }
  if (isNewest) {
    return `The list has ${countOfJobs(total)}. A look reads the newest ${read.toLocaleString('en-US')} of them.`;
  }
  return isWhole
    ? `The list has ${countOfJobs(read)}, and a look reads all of them.`
    : `Only ${read.toLocaleString('en-US')} of ${countOfJobs(total)} could be read.`;
}

/** What the app found when it read a list once, before somebody adds it. */
export function ListCheckResult({ check }: { check: ListCheck }) {
  const { read, fitting, titles, message, has_texts: hasTexts } = check;
  // Nothing is wrong with an employer that has no open job today.
  const isFine = (check.is_whole || check.is_newest) && read > 0;
  const Icon = isFine ? BadgeCheck : CircleAlert;
  return (
    <div
      className={`flex gap-2.5 rounded-lg border px-3 py-2.5 ${
        isFine ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10'
      }`}
    >
      <Icon
        aria-hidden="true"
        className={`mt-0.5 h-4 w-4 shrink-0 ${isFine ? 'text-success' : 'text-warning'}`}
      />
      <div className="min-w-0 space-y-1.5">
        <p className={`${LINE_CLASS} font-semibold text-text-primary`}>{describePart(check)}</p>
        {message && <p className={`${LINE_CLASS} text-text-primary`}>{message}</p>}
        {read > 0 && (
          <>
            <p className={`${LINE_CLASS} text-text-secondary`}>
              {fitting === 0
                ? 'None of these jobs fits what you look for at the moment, so all of them would be left out.'
                : `${countOfJobs(fitting)} ${fitting === 1 ? 'fits' : 'fit'} what you look for. The other ${(read - fitting).toLocaleString('en-US')} would be left out.`}{' '}
              {hasTexts
                ? 'The list has the texts of its jobs, too.'
                : 'The list does not have the texts of its jobs, so a look opens the pages of those that can fit, one after the other.'}
            </p>
            {titles.length > 0 && (
              <div className="space-y-1">
                <p className={`${LINE_CLASS} text-text-secondary`}>Some of its jobs:</p>
                <ul className={`${LINE_CLASS} list-disc space-y-0.5 pl-4 text-text-secondary`}>
                  {titles.map((title, index) => (
                    <li key={`${index} ${title}`}>{title}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
