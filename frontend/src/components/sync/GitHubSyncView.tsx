import { FolderGit2, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  GitHubProfileReadme,
  GitHubRepository,
  GitHubStatusResponse,
  UpdateRepositoryResponse,
} from '../../api/githubTypes';
import type { ProfessionalProfile } from '../../api/profileTypes';
import type { GeminiTier, LLMProvider } from '../../api/types';
import { errorMessage } from '../../utils/errorMessage';
import { GitHubReadmePanel } from './GitHubReadmePanel';
import { RepositoryDetailsPanel } from './RepositoryDetailsPanel';

interface GitHubSyncViewProps {
  api: StudioApiClient;
  profile: ProfessionalProfile;
  /** The model that writes the repository suggestions. */
  provider?: LLMProvider;
  geminiTier?: GeminiTier | null;
  /** Called when a change here also changed the stored profile. */
  onProfileChanged?: () => void;
}

const TOKEN_HINT =
  'Your account is not connected for publishing (the README explains how). You can still copy every text.';

/**
 * Exports the Career Database to GitHub: a profile README generated from it
 * (only the marked Career Architect block is replaced when republishing) and
 * better public details for each repository. Nothing is sent to GitHub until
 * the user confirms.
 */
export function GitHubSyncView({
  api,
  profile,
  provider,
  geminiTier,
  onProfileChanged,
}: GitHubSyncViewProps) {
  const [status, setStatus] = useState<GitHubStatusResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [readme, setReadme] = useState<GitHubProfileReadme | null>(null);
  const [repos, setRepos] = useState<GitHubRepository[] | null>(null);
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

  const handleUpdated = (previous: GitHubRepository, result: UpdateRepositoryResponse) => {
    setActionError(null);
    setRepos((prev) =>
      (prev ?? []).map((repo) =>
        repo.full_name === previous.full_name ? result.repository : repo,
      ),
    );
    setNotice({
      text: `Updated ${result.repository.name} on GitHub.`,
      url: result.repository.html_url,
    });
    if (result.project_relinked) {
      onProfileChanged?.();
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
          Publish a profile README generated from your Career Database and improve how your
          repositories present themselves. To add repositories as projects, use Import from GitHub in Career Intake.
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

          <RepositoryDetailsPanel
            api={api}
            repos={repos}
            provider={provider}
            geminiTier={geminiTier}
            canPublish={canPublish}
            publishHint={TOKEN_HINT}
            onUpdated={handleUpdated}
            onError={(message) => {
              setNotice(null);
              setActionError(message);
            }}
          />
        </>
      )}
    </div>
  );
}
