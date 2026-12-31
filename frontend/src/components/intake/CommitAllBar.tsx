import { CheckCheck, Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { IntakeDraft } from '../../api/profileTypes';
import { summarizeEntry } from '../database/entrySummary';
import { getSectionLabel } from '../database/sectionMeta';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { countOf } from '../../utils/countOf';

interface KeyedDraft {
  key: number;
  draft: IntakeDraft;
}

interface CommitAllBarProps {
  drafts: readonly KeyedDraft[];
  committing: boolean;
  /** The draft the last run stopped at because it failed or asked something. */
  stoppedAt: number | null;
  onCommitAll: (keys: readonly number[]) => void;
}

function draftLabel(draft: IntakeDraft): string {
  return draft.section === 'profileCore'
    ? 'Tagline & About'
    : draft.item_label || summarizeEntry(draft.section, draft.item).title;
}

const plural = (count: number) => countOf(count, 'entry', 'entries');

/**
 * Saves every reviewed draft of a request in one go. Deletions are listed for
 * confirmation first and run last, after everything else has been saved.
 */
export function CommitAllBar({ drafts, committing, stoppedAt, onCommitAll }: CommitAllBarProps) {
  const [confirming, setConfirming] = useState(false);
  const deletions = drafts.filter(({ draft }) => draft.action === 'delete');
  const saves = drafts.filter(({ draft }) => draft.action !== 'delete');
  const stopped = drafts.find(({ key }) => key === stoppedAt);

  const run = () => {
    setConfirming(false);
    onCommitAll([...saves, ...deletions].map(({ key }) => key));
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="min-w-0 flex-1 basis-60 cursor-text select-text text-xs text-text-muted">
        {stopped && !committing
          ? `“${draftLabel(stopped.draft)}” needs your attention before the rest can be saved.`
          : `The assistant drafted ${drafts.length} entries from your notes. Review each one, then save them one by one or all at once.`}
      </p>
      <button
        type="button"
        disabled={committing}
        onClick={() => (deletions.length > 0 ? setConfirming(true) : run())}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {committing ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <CheckCheck className="h-3.5 w-3.5" />
        )}
        {committing ? 'Saving all...' : `Commit All to Database (${drafts.length})`}
      </button>
      {confirming && (
        <ConfirmDialog
          title={`Delete ${plural(deletions.length)}${saves.length > 0 ? ' and save the rest' : ''}?`}
          confirmLabel="Commit All"
          onConfirm={run}
          onCancel={() => setConfirming(false)}
        >
          {saves.length > 0 && <p>{plural(saves.length)} will be saved. These will be deleted:</p>}
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {deletions.map(({ key, draft }) => (
              <li key={key}>
                {draftLabel(draft)}
                {draft.section !== 'profileCore' && ` (${getSectionLabel(draft.section)})`}
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </div>
  );
}
