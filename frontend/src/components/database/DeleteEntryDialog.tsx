import type { ProfileLocale, ProfileSectionName } from '../../api/profileTypes';
import { countOf } from '../../utils/countOf';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { summarizeEntry } from './entrySummary';
import { PROFILE_SECTIONS } from './sectionMeta';

interface DeleteEntryDialogProps {
  section: ProfileSectionName;
  item: Readonly<Record<string, unknown>>;
  locale: ProfileLocale;
  /** How many entries are linked to it, for a skill. */
  useCount: number;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before an entry of the Career Database is deleted, and says what else that changes. */
export function DeleteEntryDialog({
  section,
  item,
  locale,
  useCount,
  busy,
  error,
  onConfirm,
  onCancel,
}: DeleteEntryDialogProps) {
  const { title, titleLang, facts } = summarizeEntry(section, item, locale);
  const singular = PROFILE_SECTIONS.find(({ key }) => key === section)?.singular ?? 'Entry';
  // Enough to tell it from another one with the same title.
  const [fact] = facts;
  return (
    <ConfirmDialog
      title={`Delete this ${singular.toLowerCase()}?`}
      confirmLabel={`Delete ${singular}`}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      “<span lang={titleLang}>{title}</span>”
      {fact && (
        <>
          {' '}
          (<span lang={fact.lang}>{fact.text}</span>)
        </>
      )}{' '}
      is deleted from your Career Database for good.
      {useCount > 0 && ` It is also unlinked from ${countOf(useCount, 'entry', 'entries')}.`}{' '}
      Documents you have already saved stay as they are.
    </ConfirmDialog>
  );
}
