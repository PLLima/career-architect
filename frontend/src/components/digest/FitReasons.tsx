import type { FoundJobDetails } from '../../api/digestTypes';
import type { Loaded } from '../../hooks/useLoaded';
import { smallButtonClass } from '../ui/dialogButtons';
import { FitParts } from '../ui/FitParts';

/** How the number of a job came about. */
export function FitReasons({ value, error, retry }: Loaded<FoundJobDetails>) {
  return error ? (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
      <span className="cursor-text select-text">{error}</span>
      <button type="button" onClick={retry} className={smallButtonClass}>
        Try Again
      </button>
    </div>
  ) : (
    <div className="space-y-2">
      <p role="status" className={value ? 'sr-only' : 'text-xs text-text-muted'}>
        {value ? '' : 'Loading the reasons...'}
      </p>
      {value && <FitParts parts={value.fit_parts} heading="h4" />}
    </div>
  );
}
