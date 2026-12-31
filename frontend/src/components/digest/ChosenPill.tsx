import { X } from 'lucide-react';

interface ChosenPillProps {
  name: string;
  /** What pressing it does, where the name alone does not say it. */
  removes?: string;
  onRemove: () => void;
}

/** Something that was entered or chosen, with a way to take it back. */
export function ChosenPill({ name, removes = name, onRemove }: ChosenPillProps) {
  return (
    <button
      type="button"
      data-removes="pill"
      aria-label={`Remove ${removes}`}
      onClick={onRemove}
      className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-left text-[11px] font-medium text-text-primary transition-colors hover:border-accent"
    >
      <span className="min-w-0 wrap-anywhere">{name}</span>
      <X aria-hidden="true" className="h-3 w-3 shrink-0 text-text-muted" />
    </button>
  );
}
