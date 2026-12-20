import { Loader2, Trash2 } from 'lucide-react';
import { type Ref, useImperativeHandle, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { EmbeddedItemDeleteResponse, IntakeEntryDraft } from '../../api/profileTypes';
import { getSectionLabel, summarizeSectionItem } from '../database/sectionMeta';
import { errorMessage } from '../../utils/errorMessage';
import type { IntakeCardHandle } from './useCommitAll';

interface IntakeDeleteCardProps {
  ref?: Ref<IntakeCardHandle>;
  api: StudioApiClient;
  /** A draft with `action: 'delete'`: `item` is the stored entry. */
  draft: IntakeEntryDraft;
  /** e.g. "1 of 2" when one request drafted several entries. */
  positionLabel?: string;
  onDeleted: (result: EmbeddedItemDeleteResponse) => void;
  /** Keep the entry. */
  onDiscard: () => void;
}

/**
 * Confirms removing a stored Career Database entry that the Career Intake
 * notes asked to delete. Nothing is removed until the user confirms.
 */
export function IntakeDeleteCard({
  ref,
  api,
  draft,
  positionLabel,
  onDeleted,
  onDiscard,
}: IntakeDeleteCardProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = summarizeSectionItem(draft.section, draft.item);
  const label = draft.item_label || summary.title;

  const handleDelete = async (): Promise<boolean> => {
    if (!draft.item_id) {
      return false;
    }
    setDeleting(true);
    setError(null);
    try {
      onDeleted(await api.deleteProfileSectionItem(draft.section, draft.item_id));
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Failed to delete the entry.'));
      setDeleting(false);
      return false;
    }
  };
  useImperativeHandle(ref, () => ({ save: handleDelete }));

  return (
    <section
      data-testid="intake-delete-review"
      className="space-y-3 rounded-2xl border border-red-500/40 bg-surface-panel p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="cursor-text select-text rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
          {getSectionLabel(draft.section)}
        </span>
        <span className="cursor-text select-text rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">
          Delete
        </span>
        {positionLabel && (
          <span className="cursor-text select-text text-[11px] font-medium text-text-muted">
            {positionLabel}
          </span>
        )}
      </div>
      <div className="cursor-text select-text space-y-1 text-xs">
        <p className="font-semibold text-text-primary">
          Remove “{label}” from {getSectionLabel(draft.section)}?
        </p>
        {[summary.subtitle, summary.period].filter(Boolean).length > 0 && (
          <p className="text-text-muted">
            {[summary.subtitle, summary.period].filter(Boolean).join(' • ')}
          </p>
        )}
        <p className="text-text-secondary">{draft.rationale}</p>
      </div>
      {error && (
        <p
          role="alert"
          className="cursor-text select-text rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
        <button
          type="button"
          disabled={deleting}
          onClick={onDiscard}
          className="inline-flex cursor-pointer items-center rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          Keep it
        </button>
        <button
          type="button"
          disabled={deleting || !draft.item_id}
          onClick={() => void handleDelete()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {deleting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" />
          )}
          {deleting ? 'Deleting...' : 'Delete from Career Database'}
        </button>
      </div>
    </section>
  );
}
