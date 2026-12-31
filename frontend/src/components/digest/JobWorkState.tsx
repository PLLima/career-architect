import { Square } from 'lucide-react';
import type { JobAim, JobWork } from '../../hooks/useJobActions';
import { smallButtonClass } from '../ui/dialogButtons';

const STEP_LABELS: Record<NonNullable<JobWork['step']>, string> = {
  deciding: 'Saving...',
  reading: 'Reading the page of the job first...',
  adding: 'Adding it to Applications...',
};

interface JobWorkStateProps {
  work: JobWork;
  onAdd: (aim: JobAim, withoutText?: boolean) => void;
  onStopReading: () => void;
}

/** How far something is that a person does with a job, or why it did not work. */
export function JobWorkState({ work, onAdd, onStopReading }: JobWorkStateProps) {
  const { step, error, aim } = work;
  return (
    <>
      <div role="status" className="text-xs text-text-muted empty:hidden">
        {step && STEP_LABELS[step]}
      </div>
      {step === 'reading' && (
        <button type="button" onClick={onStopReading} className={smallButtonClass}>
          <Square aria-hidden="true" className="h-3 w-3" />
          Stop
        </button>
      )}
      {error && (
        <div
          role="alert"
          className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger"
        >
          <span className="min-w-0 cursor-text select-text wrap-anywhere">{error}</span>
          {aim && (
            <button type="button" onClick={() => onAdd(aim, true)} className={smallButtonClass}>
              Go On Without the Text
            </button>
          )}
        </div>
      )}
    </>
  );
}
