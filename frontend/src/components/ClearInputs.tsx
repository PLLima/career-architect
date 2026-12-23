import { Eraser, Undo2 } from 'lucide-react';
import type { ClearedBy } from '../hooks/useClearableInputs';
import { announce } from '../utils/announce';

interface ClearInputsProps {
  /** Something is typed or attached. */
  hasInputs: boolean;
  /** Why everything is empty, while it can be brought back. */
  clearedBy: ClearedBy | null;
  /** What goes, for screen readers: "notes and attachments". */
  what: string;
  /** Said when the work was done: "Cleared after publishing." */
  doneNote: string;
  disabled: boolean;
  onClear: () => void;
  onUndo: () => void;
}

/**
 * Empties the inputs of a form, attachments included, and then offers to bring them back in
 * the same place. It takes no room while there is nothing to clear.
 */
export function ClearInputs({
  hasInputs,
  clearedBy,
  what,
  doneNote,
  disabled,
  onClear,
  onUndo,
}: ClearInputsProps) {
  if (!hasInputs && !clearedBy) {
    return null;
  }
  const Icon = hasInputs ? Eraser : Undo2;
  return (
    // As tall as the label next to it, so nothing moves when it appears.
    <div className="-my-1 ml-auto flex items-center gap-1 text-[11px] text-text-muted">
      {!hasInputs && (
        <span className="cursor-text select-text">
          {clearedBy === 'saving' ? doneNote : 'Cleared.'}
        </span>
      )}
      {/* One button for both, so the keyboard stays where it was. */}
      <button
        type="button"
        disabled={disabled}
        aria-label={hasInputs ? `Clear all ${what}` : `Undo: bring back the ${what}`}
        onClick={() => {
          (hasInputs ? onClear : onUndo)();
          announce(hasInputs ? 'Cleared' : 'Brought back');
        }}
        className="-mr-2 inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-text-secondary transition enabled:hover:text-text-primary enabled:hover:underline disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />
        {hasInputs ? 'Clear All' : 'Undo'}
      </button>
    </div>
  );
}
