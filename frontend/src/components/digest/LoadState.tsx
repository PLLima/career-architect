import { Loader2 } from 'lucide-react';
import { secondaryButtonClass } from '../ui/dialogButtons';

interface LoadStateProps {
  /** Why it could not be loaded, or "" while it is under way. */
  error: string;
  /** What is said meanwhile. */
  loading: string;
  onRetry: () => void;
}

/** Stands where something is that the service has not given yet. */
export function LoadState({ error, loading, onRetry }: LoadStateProps) {
  return error ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-danger"
    >
      <span className="min-w-0 cursor-text select-text wrap-anywhere">{error}</span>
      <button type="button" onClick={onRetry} className={secondaryButtonClass}>
        Try Again
      </button>
    </div>
  ) : (
    <p role="status" className="flex items-center gap-2 text-xs text-text-muted">
      <Loader2
        aria-hidden="true"
        className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
      />
      {loading}
    </p>
  );
}
