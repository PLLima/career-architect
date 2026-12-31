import { useCallback } from 'react';
import type { FoundJobDetails } from '../../api/digestTypes';
import { useLoaded } from '../../hooks/useLoaded';
import { smallButtonClass } from '../ui/dialogButtons';
import { FitParts } from '../ui/FitParts';

interface FitReasonsProps {
  id: string;
  jobId: string;
  load: (id: string, signal: AbortSignal) => Promise<FoundJobDetails>;
}

/** How the number of a job came about. */
export function FitReasons({ id, jobId, load }: FitReasonsProps) {
  const { value, error, retry } = useLoaded(
    useCallback((signal: AbortSignal) => load(jobId, signal), [load, jobId]),
    'The reasons could not be loaded.',
  );
  return (
    <div id={id} className="space-y-2">
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
          <span className="cursor-text select-text">{error}</span>
          <button type="button" onClick={retry} className={smallButtonClass}>
            Try Again
          </button>
        </div>
      ) : (
        <>
          <p role="status" className={value ? 'sr-only' : 'text-xs text-text-muted'}>
            {value ? '' : 'Loading the reasons...'}
          </p>
          {value && <FitParts parts={value.fit_parts} heading="h4" />}
        </>
      )}
    </div>
  );
}
