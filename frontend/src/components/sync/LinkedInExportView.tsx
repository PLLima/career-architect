import { BriefcaseBusiness, ExternalLink } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { ProfessionalProfile, ProfileLocale } from '../../api/profileTypes';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { useLinkedInDrafts } from '../../hooks/useLinkedInDrafts';
import { normalizeDisplayHref } from '../../utils/displayLinks';
import type { LinkedInEntry } from '../../utils/linkedinBrowse';
import { withDrafts } from '../../utils/linkedinDrafts';
import {
  type LinkedInField,
  type LinkedInGroupKey,
  buildLinkedInGroups,
} from '../../utils/linkedinExport';
import {
  type CopiedSnapshot,
  copyStatus,
  loadCopiedSnapshot,
  rememberCopied,
  snapshotKey,
} from '../../utils/linkedinSnapshot';
import type { ModelChoice } from '../../utils/modelChoice';
import { resolveProfileLocale } from '../../utils/translationReference';
import { LocaleToggleGroup } from '../database/LocalizedFields';
import { togglePillClass } from '../ui/togglePill';
import { LinkedInBlockList } from './LinkedInBlockList';
import { LinkedInPostPanel } from './LinkedInPostPanel';

interface LinkedInExportViewProps extends ModelChoice {
  api: StudioApiClient;
  profile: ProfessionalProfile;
}

type GroupFilter = LinkedInGroupKey | 'all' | 'posts';

/**
 * Policy-safe LinkedIn export: every profile section as plain-text blocks to
 * copy into LinkedIn by hand, checked against LinkedIn's character limits,
 * with what changed since the last copy, texts a model can write on request,
 * and editable announcement posts. Career Architect never signs in to LinkedIn or posts for the user.
 */
export function LinkedInExportView({
  api,
  profile,
  provider,
  geminiTier,
}: LinkedInExportViewProps) {
  const [locale, setLocale] = useState<ProfileLocale>(() =>
    resolveProfileLocale(profile.metadata?.defaultLanguage),
  );
  const [filter, setFilter] = useState<GroupFilter>('all');
  const [snapshot, setSnapshot] = useState<CopiedSnapshot>(() => loadCopiedSnapshot());
  const clipboard = useCopyFeedback();

  const model = { provider, geminiTier };
  const writer = useLinkedInDrafts({ api, profile, locale, model });
  const { drafts } = writer;

  const storedGroups = useMemo(() => buildLinkedInGroups(profile, locale), [profile, locale]);
  const groups = useMemo(
    () => withDrafts(storedGroups, drafts, locale),
    [storedGroups, drafts, locale],
  );
  const entries = useMemo<LinkedInEntry[]>(
    () =>
      groups
        .filter((group) => filter === 'all' || filter === group.key)
        .flatMap((group) => group.blocks.map((block) => ({ ...block, sectionLabel: group.label })))
        .map((entry, position) => ({ ...entry, position })),
    [groups, filter],
  );
  const pendingCount = groups
    .flatMap((group) => group.blocks)
    .flatMap((block) =>
      block.fields.filter(
        (field) =>
          !field.info &&
          copyStatus(snapshot, snapshotKey(locale, block.id, field.key), field.text) !== 'copied',
      ),
    ).length;

  const copyField = async (entry: LinkedInEntry, field: LinkedInField) => {
    const key = snapshotKey(locale, entry.id, field.key);
    if (await clipboard.copy(key, field.text)) {
      setSnapshot((prev) => rememberCopied(prev, key, field.text));
    }
  };

  const linkedinUrl = normalizeDisplayHref(profile.contact?.linkedin ?? '');

  return (
    <div className="space-y-5" data-testid="linkedin-export-view">
      <div className="border-b border-border-subtle pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="inline-flex cursor-text select-text items-center gap-2 text-base font-semibold text-text-primary">
            <BriefcaseBusiness className="h-4 w-4 text-accent" />
            LinkedIn
          </h2>
          {linkedinUrl && (
            <a
              href={linkedinUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              Open my LinkedIn profile
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        <p className="mt-1 cursor-text select-text text-xs text-text-muted">
          Copy each block into the matching LinkedIn field. Nothing is sent to LinkedIn: Career
          Architect never signs in or posts for you. Limits follow LinkedIn’s editor in 2026 and
          may change.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="LinkedIn sections" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
            className={togglePillClass(filter === 'all')}
          >
            All sections
          </button>
          {groups.map((group) => (
            <button
              key={group.key}
              type="button"
              aria-pressed={filter === group.key}
              onClick={() => setFilter(group.key)}
              className={togglePillClass(filter === group.key)}
            >
              {group.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={filter === 'posts'}
            onClick={() => setFilter('posts')}
            className={togglePillClass(filter === 'posts')}
          >
            Announcement post
          </button>
        </div>
        {filter !== 'posts' && (
          <LocaleToggleGroup
            value={locale}
            onChange={setLocale}
            ariaLabel="Language of the LinkedIn export"
            compact
          />
        )}
      </div>

      {filter === 'posts' ? (
        <LinkedInPostPanel api={api} profile={profile} locale={locale} model={model} />
      ) : groups.length === 0 ? (
        <p className="cursor-text select-text text-xs text-text-muted">
          Your Career Database has nothing to export yet.
        </p>
      ) : (
        <>
          <p className="text-[11px] text-text-muted">
            {pendingCount === 0
              ? 'Everything here matches what you last copied.'
              : `${pendingCount} ${pendingCount === 1 ? 'field differs' : 'fields differ'} from what you last copied.`}
          </p>
          {writer.error && (
            <p
              role="alert"
              className="cursor-text select-text text-xs text-red-600 dark:text-red-400"
            >
              {writer.error}
            </p>
          )}
          <LinkedInBlockList
            key={filter}
            entries={entries}
            locale={locale}
            snapshot={snapshot}
            clipboard={clipboard}
            onCopyField={(entry, field) => void copyField(entry, field)}
            writingId={writer.writingId}
            onWrite={(entry) => void writer.write(entry.id, storedGroups)}
            onStopWriting={writer.stop}
            onDiscardDraft={writer.discard}
          />
        </>
      )}
    </div>
  );
}
