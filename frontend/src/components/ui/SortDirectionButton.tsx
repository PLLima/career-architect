import { ArrowDown, ArrowUp } from 'lucide-react';
import type { SortDirection } from '../database/archivedDocumentsFilter';

/** Toggle between ascending and descending order, labelled with its current state. */
export function SortDirectionButton({
  direction,
  onToggle,
}: {
  direction: SortDirection;
  onToggle: () => void;
}) {
  const ascending = direction === 'asc';
  return (
    <button
      type="button"
      aria-label={
        ascending
          ? 'Sort ascending (switch to descending)'
          : 'Sort descending (switch to ascending)'
      }
      onClick={onToggle}
      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-surface-panel px-2.5 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary"
    >
      {ascending ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
      {ascending ? 'Asc' : 'Desc'}
    </button>
  );
}
