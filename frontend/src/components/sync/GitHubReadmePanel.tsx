import { Check, Copy, Eye, FileCode2, Github, RotateCcw, Upload } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { GitHubProfileReadme } from '../../api/githubTypes';
import type { ProfessionalProfile, ProfileLocale } from '../../api/profileTypes';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import {
  README_SECTIONS,
  README_STYLE,
  type ReadmeSection,
  buildProfileReadme,
  defaultReadmeProjectIds,
  mergeProfileReadme,
} from '../../utils/githubReadme';
import { localized, projectsByPriority } from '../../utils/profileExport';
import { resolveProfileLocale } from '../../utils/translationReference';
import { LocaleToggleGroup } from '../database/LocalizedFields';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SegmentedTabs, TabPanel, type SegmentedTab } from '../ui/SegmentedTabs';
import { togglePillClass } from '../ui/togglePill';
import { ReadmePreview } from './ReadmePreview';
import { panelCard, primaryButton, secondaryButton } from './syncStyles';

interface GitHubReadmePanelProps {
  profile: ProfessionalProfile;
  /** The README on GitHub; null while it loads. */
  readme: GitHubProfileReadme | null;
  canPublish: boolean;
  /** Why publishing is unavailable, for the disabled button. */
  publishHint: string;
  /** Publish `content`; resolves when GitHub answered, whatever it said. */
  onPublish: (content: string) => Promise<void>;
}

type ReadmeTab = 'markdown' | 'preview' | 'current';

const README_TABS: readonly SegmentedTab<ReadmeTab>[] = [
  { value: 'markdown', label: 'Markdown', icon: FileCode2 },
  { value: 'preview', label: 'Preview', icon: Eye },
  { value: 'current', label: 'Current on GitHub', icon: Github },
];

function toggled<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(value)) {
    next.add(value);
  }
  return next;
}

/** Generates the profile README from the Career Database, to edit, copy or publish. */
export function GitHubReadmePanel({
  profile,
  readme,
  canPublish,
  publishHint,
  onPublish,
}: GitHubReadmePanelProps) {
  const [locale, setLocale] = useState<ProfileLocale>(() =>
    resolveProfileLocale(profile.metadata?.defaultLanguage),
  );
  const [sections, setSections] = useState<ReadonlySet<ReadmeSection>>(
    () => new Set(README_STYLE.defaultSections),
  );
  // The user's own choice of projects; null follows the highest priorities.
  const [pickedProjects, setPickedProjects] = useState<ReadonlySet<string> | null>(null);
  // The user's own edits to the README to publish; null follows the generated one.
  const [draft, setDraft] = useState<string | null>(null);
  const [tab, setTab] = useState<ReadmeTab>('markdown');
  const tabsId = useId();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { copiedKey, failedKey, copy } = useCopyFeedback();

  const projects = useMemo(() => projectsByPriority(profile), [profile]);
  const projectIds = useMemo(
    () => pickedProjects ?? new Set(defaultReadmeProjectIds(profile)),
    [pickedProjects, profile],
  );
  const generated = useMemo(
    () => buildProfileReadme(profile, locale, sections, projectIds),
    [profile, locale, sections, projectIds],
  );
  const merged = mergeProfileReadme(readme?.content ?? '', generated);
  const content = draft ?? merged.content;
  const upToDate = Boolean(readme?.exists) && content === readme?.content;

  const publish = async () => {
    setBusy(true);
    await onPublish(content);
    setBusy(false);
    setConfirming(false);
  };

  const modeNote = upToDate
    ? 'Your profile README on GitHub already matches.'
    : merged.mode === 'create'
      ? `Publishing creates README.md in ${readme?.repository ?? 'your profile repository'}.`
      : merged.mode === 'replace-block'
        ? 'Only the Career Architect section of your README changes; the rest is kept.'
        : 'Your current README was not made with Career Architect, so publishing replaces all of it. Check “Current on GitHub” first.';

  return (
    <section aria-labelledby="github-readme-title" className={panelCard}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="github-readme-title"
          className="cursor-text select-text text-sm font-semibold text-text-primary"
        >
          Profile README
        </h3>
        <LocaleToggleGroup
          value={locale}
          onChange={(next) => {
            setLocale(next);
            setDraft(null);
          }}
          ariaLabel="Language of the profile README"
          compact
        />
      </div>
      <div role="group" aria-label="README sections" className="flex flex-wrap items-center gap-1.5">
        {README_SECTIONS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={sections.has(key)}
            onClick={() => {
              setDraft(null);
              setSections((prev) => toggled(prev, key));
            }}
            className={togglePillClass(sections.has(key))}
          >
            {label}
          </button>
        ))}
      </div>
      {sections.has('projects') && projects.length > 0 && (
        <details className="text-xs text-text-secondary">
          <summary className="w-fit cursor-pointer select-none rounded font-medium hover:text-text-primary">
            Projects to feature ({projects.filter(({ _id }) => projectIds.has(_id)).length} of{' '}
            {projects.length})
          </summary>
          <div
            role="group"
            aria-label="Projects to feature"
            className="mt-2 flex flex-wrap items-center gap-1.5"
          >
            {projects.map((project) => (
              <button
                key={project._id}
                type="button"
                aria-pressed={projectIds.has(project._id)}
                onClick={() => {
                  setDraft(null);
                  setPickedProjects(toggled(projectIds, project._id));
                }}
                className={togglePillClass(projectIds.has(project._id))}
              >
                {localized(project.name, locale)}
              </button>
            ))}
          </div>
        </details>
      )}

      <SegmentedTabs
        label="README version"
        idBase={tabsId}
        tabs={README_TABS}
        value={tab}
        onChange={setTab}
      />
      <TabPanel idBase={tabsId} value={tab}>
        {tab === 'markdown' && (
          <textarea
            aria-label="README to publish"
            lang={locale}
            value={readme ? content : ''}
            readOnly={!readme}
            onChange={(event) => setDraft(event.target.value)}
            rows={16}
            spellCheck={false}
            className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3 py-2 font-mono text-[11px] leading-relaxed text-text-primary focus:border-accent focus:outline-none"
          />
        )}
        {tab === 'preview' && <ReadmePreview markdown={content} locale={locale} />}
        {tab === 'current' && (
          <pre
            role="region"
            tabIndex={0}
            aria-label="Current README on GitHub"
            className="max-h-96 cursor-text select-text overflow-auto whitespace-pre-wrap rounded-xl border border-border-subtle bg-surface-base px-3 py-2 font-mono text-[11px] leading-relaxed text-text-secondary"
          >
            {readme?.exists ? readme.content : 'There is no profile README yet.'}
          </pre>
        )}
      </TabPanel>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="cursor-text select-text text-[11px] text-text-muted">
          {readme ? modeNote : 'Loading your current README…'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {draft !== null && (
            <button type="button" onClick={() => setDraft(null)} className={secondaryButton}>
              <RotateCcw className="h-3.5 w-3.5" />
              Discard my edits
            </button>
          )}
          <button
            type="button"
            disabled={!readme}
            onClick={() => void copy('readme', content)}
            className={secondaryButton}
          >
            {copiedKey === 'readme' ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedKey === 'readme'
              ? 'Copied'
              : failedKey === 'readme'
                ? 'Copy failed'
                : 'Copy Markdown'}
          </button>
          <button
            type="button"
            disabled={!readme || !canPublish || upToDate || !content.trim()}
            title={canPublish ? undefined : publishHint}
            onClick={() => setConfirming(true)}
            className={primaryButton}
          >
            <Upload className="h-3.5 w-3.5" />
            Publish to GitHub
          </button>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Publish README.md to ${readme?.repository ?? 'GitHub'}?`}
          confirmLabel="Publish"
          busy={busy}
          onConfirm={() => void publish()}
          onCancel={() => setConfirming(false)}
        >
          This commits the README to your public profile repository on GitHub. Earlier versions stay
          in its history.
        </ConfirmDialog>
      )}
    </section>
  );
}
