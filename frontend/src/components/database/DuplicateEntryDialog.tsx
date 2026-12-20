import { CopyCheck } from 'lucide-react';
import { useState } from 'react';
import type { SimilarEntry } from '../../api/profileTypes';
import { primaryButtonClass, quietButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';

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

  return (
    <DialogFrame
      testId="duplicate-entry-dialog"
      role={identical ? 'alertdialog' : 'dialog'}
      icon={CopyCheck}
      title={
        identical
          ? `Already in ${sectionLabel}`
          : `A similar entry is already in ${sectionLabel}`
      }
      description={
        identical
          ? `“${identical.label}” has exactly this content, so nothing was saved.`
          : matches.length > 1
            ? 'These entries look like the one you are adding. Update one of them instead of adding a duplicate?'
            : `“${chosen?.label}” looks like the entry you are adding. Update it instead of adding a duplicate?`
      }
      onClose={onClose}
      footer={
        identical ? (
          <>
            {onOpenExisting && (
              <button
                type="button"
                onClick={() => onOpenExisting(identical)}
                className={secondaryButtonClass}
              >
                Open existing entry
              </button>
            )}
            <button type="button" onClick={onClose} className={primaryButtonClass}>
              OK
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className={quietButtonClass}>
              Cancel
            </button>
            <button type="button" onClick={onAddAnyway} className={secondaryButtonClass}>
              Add as new
            </button>
            <button
              type="button"
              onClick={() => chosen && onUpdate(chosen)}
              className={primaryButtonClass}
            >
              Review &amp; update it
            </button>
          </>
        )
      }
    >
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
    </DialogFrame>
  );
}
