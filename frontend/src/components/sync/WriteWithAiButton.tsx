import { Loader2, Sparkles, Square } from 'lucide-react';
import { secondaryButton } from './syncStyles';

interface WriteWithAiButtonProps {
  /** What is written, for screen readers. */
  subject: string;
  /** What one press writes besides the text on screen, e.g. "in all languages". */
  scope?: string;
  /** A written text exists already. */
  again: boolean;
  writing: boolean;
  disabled?: boolean;
  onWrite: () => void;
  onStop: () => void;
}

/** Asks the model for a draft; while it writes, stops it. */
export function WriteWithAiButton({
  subject,
  scope = '',
  again,
  writing,
  disabled = false,
  onWrite,
  onStop,
}: WriteWithAiButtonProps) {
  if (writing) {
    return (
      <span role="status" className="inline-flex items-center gap-2 text-[11px] text-text-secondary">
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
        Writing…
        <button type="button" onClick={onStop} className={secondaryButton}>
          <Square className="h-3 w-3" />
          Stop
        </button>
      </span>
    );
  }
  const label = `${again ? 'Rewrite with AI' : 'Write with AI'} ${scope}`.trim();
  return (
    <button
      type="button"
      aria-label={`${label}: ${subject}`}
      disabled={disabled}
      onClick={onWrite}
      className={secondaryButton}
    >
      <Sparkles className="h-3.5 w-3.5 text-accent" />
      {label}
    </button>
  );
}

/** What to check in a text the model wrote. */
export function DraftWarnings({ warnings }: { warnings: readonly string[] }) {
  return warnings.length === 0 ? null : (
    <ul className="space-y-0.5 text-[11px] text-warning">
      {warnings.map((warning) => (
        <li key={warning}>{warning}</li>
      ))}
    </ul>
  );
}
