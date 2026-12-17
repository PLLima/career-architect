import { Check, Copy, FolderGit2, Loader2, RotateCcw, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  GitHubProfileReadme,
  GitHubRepository,
  GitHubStatusResponse,
} from '../../api/githubTypes';
import type { ProfessionalProfile, ProfileLocale } from '../../api/profileTypes';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import {
  README_SECTIONS,
  type ReadmeSection,
  buildProfileReadme,
  mergeProfileReadme,
  repositoryDescription,
} from '../../utils/githubReadme';
import { localized } from '../../utils/profileExport';
import { resolveProfileLocale } from '../../utils/translationReference';
import { LocaleToggleGroup } from '../database/LocalizedFields';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface GitHubSyncViewProps {
  api: StudioApiClient;
  profile: ProfessionalProfile;
}

type PendingAction =
  | { kind: 'readme' }
  | { kind: 'description'; repo: GitHubRepository; description: string };

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

const pillClass = (active: boolean) =>
  `cursor-pointer select-none rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
    active
      ? 'border-accent bg-accent/15 text-accent'
      : 'border-border-subtle bg-surface-elevated text-text-secondary hover:border-accent/50 hover:text-text-primary'
  }`;

const secondaryButton =
  'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50';

const primaryButton =
  'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50';

const TOKEN_HINT =
  'Publishing needs GITHUB_PROFILE_TOKEN in .env. You can still copy the Markdown.';

/**
 * Exports the Career Database to GitHub: a profile README generated from it
 * (only the marked Career Architect block is replaced when republishing) and
 * repository descriptions taken from the linked projects. Nothing is sent to
 * GitHub until the user confirms.
 */
export function GitHubSyncView({ api, profile }: GitHubSyncViewProps) {
  const [status, setStatus] = useState<GitHubStatusResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [readme, setReadme] = useState<GitHubProfileReadme | null>(null);
  const [repos, setRepos] = useState<GitHubRepository[] | null>(null);
  const [locale, setLocale] = useState<ProfileLocale>(() =>
    resolveProfileLocale(profile.metadata?.defaultLanguage),
  );
  const [sections, setSections] = useState<ReadonlySet<ReadmeSection>>(
    () => new Set(README_SECTIONS.map(({ key }) => key)),
  );
  // The user's own edits to the README to publish; null follows the generated one.
  const [draft, setDraft] = useState<string | null>(null);
  const [tab, setTab] = useState<'new' | 'current'>('new');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { copiedKey, failedKey, copy } = useCopyFeedback();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const next = await api.fetchGitHubStatus(signal);
      setStatus(next);
      if (!next.username) {
        return;
      }
      const [current, listed] = await Promise.all([
        api.fetchGitHubProfileReadme(signal),
        api.fetchGitHubRepositories(signal),
      ]);
      setReadme(current);
      setRepos(listed.repositories);
    };
    load().catch((err: unknown) => {
      if (!signal.aborted) {
        setLoadError(errorText(err, 'Could not reach GitHub.'));
      }
    });
    return () => controller.abort();
  }, [api]);

  const generated = useMemo(
    () => buildProfileReadme(profile, locale, sections),
    [profile, locale, sections],
  );
  const merged = mergeProfileReadme(readme?.content ?? '', generated);
  const content = draft ?? merged.content;
  const upToDate = Boolean(readme?.exists) && content === readme?.content;
  const canPublish = status?.can_publish === true;

  const toggleSection = (key: ReadmeSection) => {
    setDraft(null);
    setSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const descriptionRows = (repos ?? []).flatMap((repo) => {
    const project = profile.projects.find((item) => item._id === repo.project_id);
    if (!project) {
      return [];
    }
    const proposed = repositoryDescription(localized(project.briefDescription, locale));
    return [{ repo, proposed, same: proposed !== '' && proposed === repo.description.trim() }];
  });
  const unlinkedCount = (repos ?? []).filter((repo) => !repo.project_id && !repo.fork).length;

  const runPending = async () => {
    if (!pending) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      if (pending.kind === 'readme') {
        const res = await api.publishGitHubProfileReadme(content);
        setReadme((prev) => (prev ? { ...prev, exists: true, content } : prev));
        setDraft(null);
        setNotice({
          text: res.created ? 'Created your profile README.' : 'Published your profile README.',
          url: res.html_url || undefined,
        });
      } else {
        const updated = await api.updateGitHubRepositoryDescription(
          pending.repo.full_name.split('/')[0],
          pending.repo.name,
          pending.description,
        );
        setRepos((prev) =>
          (prev ?? []).map((repo) =>
            repo.full_name === pending.repo.full_name ? { ...repo, ...updated } : repo,
          ),
        );
        setNotice({ text: `Updated the description of ${pending.repo.name}.` });
      }
    } catch (err) {
      setActionError(errorText(err, 'GitHub refused the change.'));
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const modeNote = upToDate
    ? 'Your profile README on GitHub already matches.'
    : merged.mode === 'create'
      ? `Publishing creates README.md in ${readme?.repository ?? 'your profile repository'}.`
      : merged.mode === 'replace-block'
        ? 'Only the Career Architect section of your README changes; the rest is kept.'
        : 'Your current README has no Career Architect section, so publishing replaces all of it. Check “Current on GitHub” first.';

  return (
    <div className="space-y-5" data-testid="github-sync-view">
      <div className="border-b border-border-subtle pb-3">
        <h2 className="inline-flex cursor-text select-text items-center gap-2 text-base font-semibold text-text-primary">
          <FolderGit2 className="h-4 w-4 text-accent" />
          GitHub
        </h2>
        <p className="mt-1 cursor-text select-text text-xs text-text-muted">
          Publish a profile README and repository descriptions generated from your Career
          Database. To add repositories as projects, use Import from GitHub in Career Intake.
        </p>
        {status && (
          <p className="mt-2 cursor-text select-text text-[11px] text-text-secondary">
            {status.username
              ? `Account: ${status.username} (from ${
                  status.username_source === 'settings'
                    ? 'GITHUB_USERNAME'
                    : 'your profile’s GitHub link'
                })`
              : 'No GitHub account is set. Add your GitHub link in Profile Core or set GITHUB_USERNAME in .env.'}
            {status.username && !canPublish ? ` · ${TOKEN_HINT}` : ''}
          </p>
        )}
      </div>

      {loadError && (
        <p role="alert" className="cursor-text select-text text-xs text-red-500">
          {loadError}
        </p>
      )}
      {actionError && (
        <p role="alert" className="cursor-text select-text text-xs text-red-500">
          {actionError}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="cursor-text select-text rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500 dark:text-emerald-400"
        >
          {notice.text}{' '}
          {notice.url && (
            <a href={notice.url} target="_blank" rel="noreferrer" className="underline">
              View on GitHub
            </a>
          )}
        </p>
      )}

      {!status && !loadError && (
        <p className="inline-flex items-center gap-1.5 text-xs text-text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Checking your GitHub account…
        </p>
      )}

      {status?.username && (
        <>
          <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
                Profile README
              </h3>
              <LocaleToggleGroup
                value={locale}
                onChange={(next) => {
                  setLocale(next);
                  setDraft(null);
                }}
                ariaLabel="Language of the GitHub export"
                compact
              />
            </div>
            <div
              role="group"
              aria-label="README sections"
              className="flex flex-wrap items-center gap-1.5"
            >
              {README_SECTIONS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={sections.has(key)}
                  onClick={() => toggleSection(key)}
                  className={pillClass(sections.has(key))}
                >
                  {label}
                </button>
              ))}
            </div>

            <div role="tablist" aria-label="README version" className="flex gap-1">
              {(
                [
                  ['new', 'README to publish'],
                  ['current', 'Current on GitHub'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  onClick={() => setTab(value)}
                  className={pillClass(tab === value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'new' ? (
              <textarea
                aria-label="README to publish"
                value={readme ? content : ''}
                readOnly={!readme}
                onChange={(event) => setDraft(event.target.value)}
                rows={16}
                spellCheck={false}
                className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3 py-2 font-mono text-[11px] leading-relaxed text-text-primary focus:border-accent focus:outline-none"
              />
            ) : (
              <pre
                aria-label="Current README on GitHub"
                className="max-h-96 cursor-text select-text overflow-auto whitespace-pre-wrap rounded-xl border border-border-subtle bg-surface-base px-3 py-2 font-mono text-[11px] leading-relaxed text-text-secondary"
              >
                {readme?.exists ? readme.content : 'There is no profile README yet.'}
              </pre>
            )}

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
                  title={canPublish ? undefined : TOKEN_HINT}
                  onClick={() => setPending({ kind: 'readme' })}
                  className={primaryButton}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Publish to GitHub
                </button>
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface-panel p-4">
            <div>
              <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
                Repository descriptions
              </h3>
              <p className="mt-0.5 cursor-text select-text text-[11px] text-text-muted">
                Each project linked to one of your repositories proposes its brief description
                (plain text, up to 350 characters).
                {unlinkedCount > 0 &&
                  ` ${unlinkedCount} ${unlinkedCount === 1 ? 'repository is' : 'repositories are'} not linked to a project yet.`}
              </p>
            </div>
            {!repos ? (
              <p className="text-xs text-text-muted">Loading repositories…</p>
            ) : descriptionRows.length === 0 ? (
              <p className="cursor-text select-text text-xs text-text-muted">
                No project links to one of your repositories yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {descriptionRows.map(({ repo, proposed, same }) => (
                  <li
                    key={repo.full_name}
                    className="rounded-xl border border-border-subtle bg-surface-base px-3 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-text-primary">{repo.name}</span>
                      {same ? (
                        <span className="text-[11px] text-emerald-500">Up to date</span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canPublish || !proposed}
                          title={
                            !canPublish
                              ? TOKEN_HINT
                              : !proposed
                                ? 'The project has no brief description in this language'
                                : undefined
                          }
                          onClick={() =>
                            setPending({ kind: 'description', repo, description: proposed })
                          }
                          className={secondaryButton}
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Update on GitHub
                        </button>
                      )}
                    </div>
                    <dl className="mt-1.5 grid gap-1 text-[11px] sm:grid-cols-[7.5rem_1fr]">
                      <dt className="text-text-muted">On GitHub</dt>
                      <dd className="cursor-text select-text text-text-secondary">
                        {repo.description || '(none)'}
                      </dd>
                      <dt className="text-text-muted">Career Database</dt>
                      <dd className="cursor-text select-text text-text-primary">
                        {proposed || '(no brief description)'}
                      </dd>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {pending && (
        <ConfirmDialog
          title={
            pending.kind === 'readme'
              ? `Publish README.md to ${readme?.repository ?? 'GitHub'}?`
              : `Update the description of ${pending.repo.full_name}?`
          }
          confirmLabel={pending.kind === 'readme' ? 'Publish' : 'Update'}
          busy={busy}
          onConfirm={() => void runPending()}
          onCancel={() => setPending(null)}
        >
          {pending.kind === 'readme'
            ? 'This commits the README to your public profile repository on GitHub. Earlier versions stay in its history.'
            : `GitHub will show: “${pending.description}”`}
        </ConfirmDialog>
      )}
    </div>
  );
}
