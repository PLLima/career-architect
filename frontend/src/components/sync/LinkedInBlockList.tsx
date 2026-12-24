import { useMemo } from 'react';
import { useBrowse } from '../../hooks/useBrowse';
import type { useCopyFeedback } from '../../hooks/useCopyFeedback';
import {
  LINKEDIN_BROWSE_CONFIG,
  linkedInSearchText,
  type LinkedInBrowseContext,
  type LinkedInEntry,
} from '../../utils/linkedinBrowse';
import { writableText } from '../../utils/linkedinDrafts';
import type { LinkedInField } from '../../utils/linkedinExport';
import { copyStatus, snapshotKey, type CopiedSnapshot } from '../../utils/linkedinSnapshot';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { SortControls } from '../ui/SortControls';
import { LinkedInFieldRow } from './LinkedInFieldRow';
import { MediaIdeas } from './MediaIdeas';
import { WriteWithAiButton } from './WriteWithAiButton';

interface LinkedInBlockListProps {
  /** Stable while nothing changed. */
  entries: LinkedInEntry[];
  locale: string;
  snapshot: CopiedSnapshot;
  clipboard: ReturnType<typeof useCopyFeedback>;
  onCopyField: (entry: LinkedInEntry, field: LinkedInField) => void;
  /** The block a model is writing, if any. */
  writingId: string | null;
  onWrite: (entry: LinkedInEntry) => void;
  onStopWriting: () => void;
  /** Go back to the Career Database text of one field, in every language. */
  onDiscardDraft: (blockId: string, fieldKey: string) => void;
}

/** One section's blocks (or every section's), searched, filtered, sorted and paged. */
export function LinkedInBlockList({
  entries,
  locale,
  snapshot,
  clipboard,
  onCopyField,
  writingId,
  onWrite,
  onStopWriting,
  onDiscardDraft,
}: LinkedInBlockListProps) {
  const ctx = useMemo<LinkedInBrowseContext>(
    () => ({
      needsCopy: (entry, field) =>
        copyStatus(snapshot, snapshotKey(locale, entry.id, field.key), field.text) !== 'copied',
    }),
    [locale, snapshot],
  );
  const browse = useBrowse({
    items: entries,
    config: LINKEDIN_BROWSE_CONFIG,
    ctx,
    searchText: linkedInSearchText,
    initialPageSize: PAGE_SIZE_OPTIONS[0],
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
          Blocks ({browse.visible.length})
        </h3>
        <SortControls {...browse.sortProps} />
      </div>
      <BrowseBar itemNoun="blocks" {...browse.barProps} />
      {browse.visible.length === 0 && (
        <p className="cursor-text select-text text-xs text-text-muted">
          No block matches your search and filters.
        </p>
      )}
      {browse.pageItems.map((entry) => (
        <article
          key={entry.id}
          aria-label={`${entry.sectionLabel}: ${entry.title}`}
          className="space-y-2.5 rounded-2xl border border-border-subtle bg-surface-panel p-4"
        >
          <header className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="cursor-text select-text text-xs font-semibold text-text-primary">
                {entry.title}
              </h4>
              {entry.subtitle && (
                <p className="cursor-text select-text text-[11px] text-text-muted">
                  {entry.subtitle}
                </p>
              )}
            </div>
            <span className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
              {writableText(entry.id) && (
                <WriteWithAiButton
                  subject={entry.title}
                  scope="in all languages"
                  again={entry.fields.some((field) => field.draft)}
                  writing={writingId === entry.id}
                  disabled={writingId !== null}
                  onWrite={() => onWrite(entry)}
                  onStop={onStopWriting}
                />
              )}
              <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                {entry.sectionLabel}
              </span>
            </span>
          </header>
          {entry.fields.map((field) => {
            const key = snapshotKey(locale, entry.id, field.key);
            const pillKey = (pill: string) => `${key}#${pill}`;
            return (
              <LinkedInFieldRow
                key={field.key}
                field={field}
                locale={locale}
                status={copyStatus(snapshot, key, field.text)}
                previous={snapshot[key]}
                copied={clipboard.copiedKey === key}
                failed={clipboard.failedKey === key}
                onCopy={() => onCopyField(entry, field)}
                copiedPill={
                  field.pills?.find((pill) => clipboard.copiedKey === pillKey(pill)) ?? null
                }
                onCopyPill={(pill) => void clipboard.copy(pillKey(pill), pill)}
                onDiscardDraft={() => onDiscardDraft(entry.id, field.key)}
              />
            );
          })}
          <MediaIdeas ideas={entry.media} title="Media and links to add" />
        </article>
      ))}
      {browse.visible.length > PAGE_SIZE_OPTIONS[0] && (
        <PaginationControls label="LinkedIn pages" itemNoun="blocks" {...browse.paginationProps} />
      )}
    </div>
  );
}
