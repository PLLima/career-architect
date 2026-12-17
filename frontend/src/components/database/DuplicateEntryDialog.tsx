import { CopyCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SimilarEntry } from '../../api/profileTypes';

interface DuplicateEntryDialogProps {
  /** Section name for the text, e.g. "Projects". */
  sectionLabel: string;
  /** Best match first; an identical first match means nothing is saved. */
  matches: SimilarEntry[];
  /** Open the chosen entry with the new values merged in, to review and save. */
  onUpdate: (match: SimilarEntry) => void;
  /** Save the new entry anyway. */
  onAddAnyway: () => void;
  /** Show the identical entry (e.g. open it in the Career Database). */
  onOpenExisting?: (match: SimilarEntry) => void;
  onClose: () => void;
}

const BUTTON_CLASS =
  'inline-flex cursor-pointer select-none items-center rounded-lg px-3.5 py-2 text-xs font-medium transition-colors';
const SECONDARY_CLASS = `${BUTTON_CLASS} border border-border-subtle bg-surface-panel text-text-secondary hover:border-accent/50 hover:text-text-primary`;
const PRIMARY_CLASS = `${BUTTON_CLASS} bg-accent font-semibold text-white shadow-sm hover:bg-accent-hover`;

/**
 * Shown before adding an entry that is already in the Career Database: an
 * identical entry is explained and nothing is saved; a similar one can be
 * updated instead, or the new entry added anyway.
 */
export function DuplicateEntryDialog({
  sectionLabel,
  matches,
  onUpdate,
  onAddAnyway,
  onOpenExisting,
  onClose,
}: DuplicateEntryDialogProps) {
  const identical = matches[0]?.identical ? matches[0] : null;
  const [chosenId, setChosenId] = useState(matches[0]?.item_id ?? '');
  const chosen = matches.find((match) => match.item_id === chosenId) ?? matches[0];

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role={identical ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="duplicate-entry-title"
        aria-describedby="duplicate-entry-description"
        data-testid="duplicate-entry-dialog"
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl"
      >
        <div className="flex items-start gap-2.5 border-b border-border-subtle px-5 py-4">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <CopyCheck className="h-4 w-4" />
          </div>
          <div>
            <h2
              id="duplicate-entry-title"
              className="cursor-text select-text text-sm font-semibold text-text-primary"
            >
              {identical
                ? `Already in ${sectionLabel}`
                : `A similar entry is already in ${sectionLabel}`}
            </h2>
            <p
              id="duplicate-entry-description"
              className="mt-0.5 cursor-text select-text text-xs leading-relaxed text-text-muted"
            >
              {identical
                ? `“${identical.label}” has exactly this content, so nothing was saved.`
                : matches.length > 1
                  ? 'These entries look like the one you are adding. Update one of them instead of adding a duplicate?'
                  : `“${chosen?.label}” looks like the entry you are adding. Update it instead of adding a duplicate?`}
            </p>
          </div>
        </div>

        {!identical && matches.length > 1 && (
          <fieldset className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-5 py-3">
            <legend className="sr-only">Similar entries</legend>
            {matches.map((match) => (
              <label
                key={match.item_id}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                  match.item_id === chosen?.item_id
                    ? 'border-accent bg-accent/10 text-text-primary'
                    : 'border-border-subtle text-text-secondary hover:border-accent/50'
                }`}
              >
                <input
                  type="radio"
                  name="duplicate-entry-choice"
                  checked={match.item_id === chosen?.item_id}
                  onChange={() => setChosenId(match.item_id)}
                  className="h-3.5 w-3.5 accent-accent"
                />
                <span className="min-w-0 flex-1 truncate font-medium">{match.label}</span>
                <span className="shrink-0 text-[11px] text-text-muted">
                  {Math.round(match.score * 100)}% alike
                </span>
              </label>
            ))}
          </fieldset>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle bg-surface-elevated/40 px-5 py-3">
          {identical ? (
            <>
              {onOpenExisting && (
                <button
                  type="button"
                  onClick={() => onOpenExisting(identical)}
                  className={SECONDARY_CLASS}
                >
                  Open existing entry
                </button>
              )}
              <button type="button" onClick={onClose} className={PRIMARY_CLASS}>
                OK
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className={`${BUTTON_CLASS} text-text-muted hover:text-text-primary`}
              >
                Cancel
              </button>
              <button type="button" onClick={onAddAnyway} className={SECONDARY_CLASS}>
                Add as new
              </button>
              <button
                type="button"
                onClick={() => chosen && onUpdate(chosen)}
                className={PRIMARY_CLASS}
              >
                Review &amp; update it
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
