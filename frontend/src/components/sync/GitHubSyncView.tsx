import { FolderGit2, Loader2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  GitHubProfileReadme,
  GitHubRepository,
  GitHubStatusResponse,
} from '../../api/githubTypes';
import type { ProfessionalProfile } from '../../api/profileTypes';
import { repositoryDescription } from '../../utils/githubReadme';
import { localized } from '../../utils/profileExport';
import { resolveProfileLocale } from '../../utils/translationReference';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { errorMessage } from '../../utils/errorMessage';
import { GitHubReadmePanel } from './GitHubReadmePanel';
import { panelCard, secondaryButton } from './syncStyles';

interface GitHubSyncViewProps {
  api: StudioApiClient;
  profile: ProfessionalProfile;
}

interface PendingDescription {
  repo: GitHubRepository;
  description: string;
}

const TOKEN_HINT =
  'Your account is not connected for publishing (the README explains how). You can still copy the Markdown.';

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
  const locale = resolveProfileLocale(profile.metadata?.defaultLanguage);
  const [pending, setPending] = useState<PendingDescription | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
        setLoadError(errorMessage(err, 'Could not reach GitHub.'));
      }
    });
    return () => controller.abort();
  }, [api]);

  const canPublish = status?.can_publish === true;

  const descriptionRows = (repos ?? []).flatMap((repo) => {
    const project = profile.projects.find((item) => item._id === repo.project_id);
    if (!project) {
      return [];
    }
    const proposed = repositoryDescription(localized(project.briefDescription, locale));
    return [{ repo, proposed, same: proposed !== '' && proposed === repo.description.trim() }];
  });
  const unlinkedCount = (repos ?? []).filter((repo) => !repo.project_id && !repo.fork).length;

  const publishReadme = async (content: string) => {
    setActionError(null);
    try {
      const res = await api.publishGitHubProfileReadme(content);
      setReadme((prev) => (prev ? { ...prev, exists: true, content } : prev));
      setNotice({
        text: res.created ? 'Created your profile README.' : 'Published your profile README.',
        url: res.html_url || undefined,
      });
    } catch (err) {
      setActionError(errorMessage(err, 'GitHub refused the change.'));
    }
  };

  const updateDescription = async () => {
    if (!pending) {
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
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
    } catch (err) {
      setActionError(errorMessage(err, 'GitHub refused the change.'));
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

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
              ? `Account: ${status.username}`
              : 'No GitHub account is set. Add your GitHub link in Profile Core.'}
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
          <GitHubReadmePanel
            profile={profile}
            readme={readme}
            canPublish={canPublish}
            publishHint={TOKEN_HINT}
            onPublish={publishReadme}
          />

          <section className={panelCard}>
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
                            setPending({ repo, description: proposed })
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
          title={`Update the description of ${pending.repo.full_name}?`}
          confirmLabel="Update"
          busy={busy}
          onConfirm={() => void updateDescription()}
          onCancel={() => setPending(null)}
        >
          {`GitHub will show: “${pending.description}”`}
        </ConfirmDialog>
      )}
    </div>
  );
}
