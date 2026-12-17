import { BriefcaseBusiness, Check, Copy, ExternalLink } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ProfessionalProfile, ProfileLocale } from '../../api/profileTypes';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { normalizeDisplayHref } from '../../utils/displayLinks';
import {
  LINKEDIN_LIMITS,
  type LinkedInField,
  type LinkedInGroupKey,
  type PostSource,
  buildAnnouncementPost,
  buildLinkedInGroups,
  postSources,
} from '../../utils/linkedinExport';
import {
  type CopiedSnapshot,
  type CopyStatus,
  copyStatus,
  loadCopiedSnapshot,
  rememberCopied,
  snapshotKey,
} from '../../utils/linkedinSnapshot';
import { resolveProfileLocale } from '../../utils/translationReference';
import { diffWords } from '../../utils/wordDiff';
import { LocaleToggleGroup } from '../database/LocalizedFields';
import { getSectionLabel } from '../database/sectionMeta';
import { SelectMenu } from '../ui/SelectMenu';
import { togglePillClass } from '../ui/togglePill';

interface LinkedInExportViewProps {
  profile: ProfessionalProfile;
}

type GroupFilter = LinkedInGroupKey | 'all' | 'posts';

const copyButtonClass =
  'inline-flex shrink-0 cursor-pointer select-none items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-[11px] font-medium text-text-secondary transition hover:border-accent hover:text-text-primary';

const STATUS_BADGE: Record<Exclude<CopyStatus, 'copied'>, { label: string; className: string }> = {
  new: { label: 'Not copied yet', className: 'bg-surface-elevated text-text-muted' },
  changed: {
    label: 'Changed since last copy',
    className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  },
};

const formatCount = (value: number) => value.toLocaleString('en-US');

function CharacterCount({ length, limit }: { length: number; limit?: number }) {
  if (!limit) {
    return <span className="text-[10px] text-text-muted">{formatCount(length)} characters</span>;
  }
  const over = length > limit;
  return (
    <span className={`text-[10px] ${over ? 'font-semibold text-red-500' : 'text-text-muted'}`}>
      {formatCount(length)} / {formatCount(limit)}
      {over && ` — ${formatCount(length - limit)} over LinkedIn’s limit`}
    </span>
  );
}

interface FieldRowProps {
  field: LinkedInField;
  status: CopyStatus;
  previous: string | undefined;
  copied: boolean;
  failed: boolean;
  onCopy: () => void;
}

function FieldRow({ field, status, previous, copied, failed, onCopy }: FieldRowProps) {
  const [showChanges, setShowChanges] = useState(false);
  const badge = field.info || status === 'copied' ? null : STATUS_BADGE[status];
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-text-secondary">{field.label}</span>
          {badge && (
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}>
              {badge.label}
            </span>
          )}
          {status === 'changed' && previous !== undefined && !field.info && (
            <button
              type="button"
              aria-pressed={showChanges}
              onClick={() => setShowChanges((prev) => !prev)}
              className="cursor-pointer text-[10px] font-medium text-accent underline-offset-2 hover:underline"
            >
              {showChanges ? 'Hide changes' : 'Show changes'}
            </button>
          )}
        </span>
        <span className="flex items-center gap-2">
          {!field.info && <CharacterCount length={field.text.length} limit={field.limit} />}
          {!field.info && (
            <button
              type="button"
              aria-label={`Copy ${field.label}`}
              onClick={onCopy}
              className={copyButtonClass}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : failed ? 'Copy failed' : 'Copy'}
            </button>
          )}
        </span>
      </div>
      {showChanges && previous !== undefined ? (
        <p
          data-testid="linkedin-diff"
          className="cursor-text select-text whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs leading-relaxed text-text-primary"
        >
          {diffWords(previous, field.text).map((segment, index) =>
            segment.type === 'same' ? (
              <span key={index}>{segment.text}</span>
            ) : segment.type === 'added' ? (
              <ins key={index} className="bg-emerald-500/15 text-emerald-600 no-underline dark:text-emerald-400">
                {segment.text}
              </ins>
            ) : (
              <del key={index} className="bg-red-500/10 text-red-500">
                {segment.text}
              </del>
            ),
          )}
        </p>
      ) : (
        <p
          className={`cursor-text select-text whitespace-pre-wrap text-xs leading-relaxed ${
            field.info ? 'text-text-muted' : 'rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-text-primary'
          }`}
        >
          {field.text}
        </p>
      )}
    </div>
  );
}

/**
 * Policy-safe LinkedIn export: every profile section as plain-text blocks to
 * copy into LinkedIn by hand, checked against LinkedIn's character limits,
 * with what changed since the last copy, plus editable announcement post
 * drafts. Career Architect never signs in to LinkedIn or posts for the user.
 */
export function LinkedInExportView({ profile }: LinkedInExportViewProps) {
  const [locale, setLocale] = useState<ProfileLocale>(() =>
    resolveProfileLocale(profile.metadata?.defaultLanguage),
  );
  const [filter, setFilter] = useState<GroupFilter>('all');
  const [changedOnly, setChangedOnly] = useState(false);
  const [snapshot, setSnapshot] = useState<CopiedSnapshot>(() => loadCopiedSnapshot());
  const [postSourceKey, setPostSourceKey] = useState('');
  // The user's edits to the post draft; null follows the generated draft.
  const [postEdit, setPostEdit] = useState<string | null>(null);
  const { copiedKey, failedKey, copy } = useCopyFeedback();

  const groups = useMemo(() => buildLinkedInGroups(profile, locale), [profile, locale]);
  const sources = useMemo(() => postSources(profile, locale), [profile, locale]);
  const sourceKey = (source: PostSource) => `${source.section}:${source.id}`;
  const activeSource = sources.find((source) => sourceKey(source) === postSourceKey) ?? sources[0];
  const generatedPost = activeSource ? buildAnnouncementPost(profile, activeSource, locale) : '';
  const post = postEdit ?? generatedPost;

  const statusOf = (blockId: string, field: LinkedInField) =>
    copyStatus(snapshot, snapshotKey(locale, blockId, field.key), field.text);

  const pendingCount = groups.reduce(
    (total, group) =>
      total +
      group.blocks.reduce(
        (sum, block) =>
          sum +
          block.fields.filter((field) => !field.info && statusOf(block.id, field) !== 'copied')
            .length,
        0,
      ),
    0,
  );

  const copyField = async (blockId: string, field: LinkedInField) => {
    const key = snapshotKey(locale, blockId, field.key);
    if (await copy(key, field.text)) {
      setSnapshot((prev) => rememberCopied(prev, key, field.text));
    }
  };

  const visibleGroups = groups
    .filter((group) => filter === 'all' || filter === group.key)
    .map((group) => ({
      ...group,
      blocks: changedOnly
        ? group.blocks.filter((block) =>
            block.fields.some((field) => !field.info && statusOf(block.id, field) !== 'copied'),
          )
        : group.blocks,
    }))
    .filter((group) => group.blocks.length > 0);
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
        <LocaleToggleGroup
          value={locale}
          onChange={(next) => {
            setLocale(next);
            setPostEdit(null);
          }}
          ariaLabel="Language of the LinkedIn export"
          compact
        />
      </div>

      {filter !== 'posts' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-text-secondary">
            <input
              type="checkbox"
              checked={changedOnly}
              onChange={(event) => setChangedOnly(event.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Only blocks to update (new or changed since the last copy)
          </label>
          <span className="text-[11px] text-text-muted">
            {pendingCount === 0
              ? 'Everything here matches what you last copied.'
              : `${pendingCount} ${pendingCount === 1 ? 'field differs' : 'fields differ'} from what you last copied.`}
          </span>
        </div>
      )}

      {filter === 'posts' ? (
        <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface-panel p-4">
          <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
            Announcement post draft
          </h3>
          {sources.length === 0 ? (
            <p className="cursor-text select-text text-xs text-text-muted">
              Add a project, experience, education entry, achievement or volunteering role to draft
              a post about it.
            </p>
          ) : (
            <>
              <SelectMenu
                ariaLabel="Entry to announce"
                value={activeSource ? sourceKey(activeSource) : ''}
                options={sources.map((source) => ({
                  value: sourceKey(source),
                  label: `${getSectionLabel(source.section)} · ${source.label}`,
                }))}
                onChange={(next) => {
                  setPostSourceKey(next);
                  setPostEdit(null);
                }}
              />
              <textarea
                aria-label="Post draft"
                value={post}
                onChange={(event) => setPostEdit(event.target.value)}
                rows={12}
                className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3 py-2 text-xs leading-relaxed text-text-primary focus:border-accent focus:outline-none"
              />
              <p className="text-[11px] text-text-muted">
                LinkedIn allows {LINKEDIN_LIMITS.post.toLocaleString('en-US')} characters per post,
                mentions and hashtags included. A post in several languages shares that total, so keep
                each language under its share (about 3,333 characters each for three).
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CharacterCount length={post.length} limit={LINKEDIN_LIMITS.post} />
                <span className="flex items-center gap-2">
                  {postEdit !== null && (
                    <button
                      type="button"
                      onClick={() => setPostEdit(null)}
                      className={copyButtonClass}
                    >
                      Discard my edits
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Copy post"
                    disabled={!post.trim()}
                    onClick={() => void copy('post', post)}
                    className={copyButtonClass}
                  >
                    {copiedKey === 'post' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'post' ? 'Copied' : failedKey === 'post' ? 'Copy failed' : 'Copy'}
                  </button>
                </span>
              </div>
            </>
          )}
        </section>
      ) : visibleGroups.length === 0 ? (
        <p className="cursor-text select-text text-xs text-text-muted">
          {changedOnly
            ? 'Nothing changed since your last copies.'
            : 'Your Career Database has nothing to export yet.'}
        </p>
      ) : (
        visibleGroups.map((group) => (
          <section key={group.key} aria-label={group.label} className="space-y-2">
            <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
              {group.label}
            </h3>
            {group.blocks.map((block) => (
              <article
                key={block.id}
                className="space-y-2.5 rounded-2xl border border-border-subtle bg-surface-panel p-4"
              >
                <header>
                  <p className="cursor-text select-text text-xs font-semibold text-text-primary">
                    {block.title}
                  </p>
                  {block.subtitle && (
                    <p className="cursor-text select-text text-[11px] text-text-muted">
                      {block.subtitle}
                    </p>
                  )}
                </header>
                {block.fields.map((field) => {
                  const key = snapshotKey(locale, block.id, field.key);
                  return (
                    <FieldRow
                      key={field.key}
                      field={field}
                      status={statusOf(block.id, field)}
                      previous={snapshot[key]}
                      copied={copiedKey === key}
                      failed={failedKey === key}
                      onCopy={() => void copyField(block.id, field)}
                    />
                  );
                })}
              </article>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
