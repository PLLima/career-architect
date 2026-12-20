import { X } from 'lucide-react';

/** The small "X" that closes a banner or reply, kept at its top right corner. */
export function DismissButton({
  label,
  onClick,
  className = 'text-text-muted hover:bg-surface-elevated hover:text-text-primary',
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`-mr-1 -mt-1 shrink-0 cursor-pointer rounded p-1.5 ${className}`}
    >
      <X className="h-3.5 w-3.5" />
    </button>
  );
}
