import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';

/** The text something was put in English from, on request. */
export function OriginalText({ text, subject }: { text: string; subject: string }) {
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return text ? (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        aria-label={`Original text: ${subject}`}
        onClick={() => setOpen(!isOpen)}
        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-text-muted transition hover:text-text-primary"
      >
        <Chevron aria-hidden="true" className="h-3 w-3" />
        Original text
      </button>
      {isOpen && (
        <div
          id={id}
          role="region"
          aria-label={`Original text: ${subject}`}
          // A long one scrolls, so the keyboard has to reach it.
          tabIndex={0}
          className="mt-1.5 max-h-80 cursor-text select-text overflow-y-auto whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface-base p-3 text-xs leading-relaxed wrap-anywhere text-text-secondary"
        >
          {text}
        </div>
      )}
    </div>
  ) : null;
}
