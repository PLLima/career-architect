import { Check, Loader2 } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { type RunProgress, formatDuration, stepLabel } from '../utils/runProgress';

interface GenerationProgressProps {
  /** Null until the first numbered step. */
  progress: RunProgress | null;
  message: string;
  /** What this pane shows once it is ready. */
  note: string;
  testId: string;
}

/**
 * What a run is doing, how far it is and how long each step took. The toolbar's status
 * line says the same to screen readers, so nothing here is announced every second.
 */
export function GenerationProgress({ progress, message, note, testId }: GenerationProgressProps) {
  return (
    <div data-testid={testId} className="flex min-h-0 flex-1 overflow-auto p-4 sm:p-6">
      <div className="m-auto flex w-full max-w-md flex-col items-center gap-4 text-center">
        <Loader2 aria-hidden="true" className="h-7 w-7 shrink-0 animate-spin text-accent" />
        <div className="space-y-1">
          <p className="cursor-text select-text text-sm font-semibold text-text-primary">
            {message}
          </p>
          {progress?.detail && (
            <p className="cursor-text select-text text-xs leading-relaxed text-text-secondary">
              {progress.detail}
            </p>
          )}
        </div>
        {progress && <Steps progress={progress} />}
        <p className="cursor-text select-text text-xs text-text-muted">{note}</p>
      </div>
    </div>
  );
}

function Steps({ progress }: { progress: RunProgress }) {
  const now = useNow();
  const { step, stepCount, startedAt, messageAt, finished } = progress;
  return (
    <div className="w-full space-y-2 text-xs">
      <div
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={stepCount}
        aria-valuenow={step - 1}
        aria-valuetext={stepLabel(progress)}
        className="h-1.5 overflow-hidden rounded-full border border-border-subtle bg-surface-elevated"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
          style={{ width: `${((step - 1) / stepCount) * 100}%` }}
        />
      </div>
      <p className="flex cursor-text select-text flex-wrap justify-between gap-x-3 text-text-secondary">
        <span className="font-medium text-text-primary">{stepLabel(progress)}</span>
        <span>
          {formatDuration(now - messageAt)} in this step, {formatDuration(now - startedAt)} in
          total
        </span>
      </p>
      {finished.length > 0 && (
        <ol aria-label="Finished steps" className="space-y-1 pt-1 text-left text-text-secondary">
          {finished.map(({ message, milliseconds }, index) => (
            <li key={`${index}-${message}`} className="flex cursor-text select-text gap-2">
              <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
              <span className="min-w-0 flex-1 break-words">{message}</span>
              <span className="shrink-0">{formatDuration(milliseconds)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
