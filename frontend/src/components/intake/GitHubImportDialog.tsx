import { FolderGit2, Loader2, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { GitHubRepository } from '../../api/githubTypes';

interface GitHubImportDialogProps {
  api: StudioApiClient;
  /** How many more documents the notes can take. */
  slots: number;
  /** Attach the chosen repositories' briefs as Markdown files. */
  onAttach: (files: File[]) => void;
  onClose: () => void;
}

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

/** Whether `repo` matches the search text (name, description, language or topics). */
function repositoryMatches(repo: GitHubRepository, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [repo.name, repo.description, repo.language, ...repo.topics].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

/**
 * Picks public GitHub repositories to attach to the Career Intake notes: each
 * becomes a Markdown file (metadata + README) the assistant drafts a project
 * from, going through the usual review, masking and duplicate checks.
 */
export function GitHubImportDialog({ api, slots, onAttach, onClose }: GitHubImportDialogProps) {
  const [repositories, setRepositories] = useState<GitHubRepository[] | null>(null);
  const [username, setUsername] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showForks, setShowForks] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [attachErrors, setAttachErrors] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .fetchGitHubRepositories(controller.signal)
      .then((res) => {
        setUsername(res.username);
        setRepositories(res.repositories);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(errorText(err, 'Could not load your GitHub repositories.'));
        }
      });
    return () => controller.abort();
  }, [api]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !attaching) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [attaching, onClose]);

  const forkCount = repositories?.filter((repo) => repo.fork).length ?? 0;
  const visible = useMemo(
    () =>
      (repositories ?? []).filter(
        (repo) => (showForks || !repo.fork) && repositoryMatches(repo, query),
      ),
    [repositories, showForks, query],
  );
  const full = selected.length >= slots;

  const toggle = (fullName: string) =>
    setSelected((prev) =>
      prev.includes(fullName) ? prev.filter((name) => name !== fullName) : [...prev, fullName],
    );

  const attachSelected = async () => {
    setAttaching(true);
    setAttachErrors([]);
    const results = await Promise.all(
      selected.map(async (fullName) => {
        const [owner, repo] = fullName.split('/');
        try {
          const brief = await api.fetchGitHubRepositoryBrief(owner, repo);
          return {
            fullName,
            file: new File([brief.markdown], brief.filename, { type: 'text/markdown' }),
          };
        } catch (err) {
          return { fullName, error: `${fullName}: ${errorText(err, 'could not be read')}` };
        }
      }),
    );
    setAttaching(false);
    const files = results.flatMap((result) => (result.file ? [result.file] : []));
    const failed = results.filter((result) => result.error);
    if (files.length > 0) {
      onAttach(files);
    }
    if (failed.length === 0) {
      onClose();
      return;
    }
    setSelected(failed.map((result) => result.fullName));
    setAttachErrors(failed.map((result) => result.error ?? ''));
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="github-import-title"
        data-testid="github-import-dialog"
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl"
      >
        <div className="flex items-start gap-2.5 border-b border-border-subtle px-5 py-4">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <FolderGit2 className="h-4 w-4" />
          </div>
          <div>
            <h2
              id="github-import-title"
              className="cursor-text select-text text-sm font-semibold text-text-primary"
            >
              Import from GitHub{username ? ` · ${username}` : ''}
            </h2>
            <p className="mt-0.5 cursor-text select-text text-xs leading-relaxed text-text-muted">
              Each repository is attached to your notes as a Markdown file (description,
              languages, topics and README). Click Draft Entry to turn them into projects.
            </p>
          </div>
        </div>

        {repositories && repositories.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle px-5 py-2.5">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search repositories</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search name, description, language or topic"
                className="w-full rounded-lg border border-border-subtle bg-surface-base py-1.5 pl-8 pr-2.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </label>
            {forkCount > 0 && (
              <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-text-secondary">
                <input
                  type="checkbox"
                  checked={showForks}
                  onChange={(event) => setShowForks(event.target.checked)}
                  className="h-3.5 w-3.5 accent-accent"
                />
                Show forks ({forkCount})
              </label>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {loadError ? (
            <p role="alert" className="cursor-text select-text text-xs text-red-500">
              {loadError}
            </p>
          ) : !repositories ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading repositories…
            </p>
          ) : visible.length === 0 ? (
            <p className="cursor-text select-text text-xs text-text-muted">
              {repositories.length === 0
                ? 'This account has no public repositories.'
                : 'No repository matches the search.'}
            </p>
          ) : (
            <fieldset className="space-y-1.5">
              <legend className="sr-only">Repositories</legend>
              {visible.map((repo) => {
                const checked = selected.includes(repo.full_name);
                return (
                  <label
                    key={repo.full_name}
                    className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      checked
                        ? 'border-accent bg-accent/10 text-text-primary'
                        : 'border-border-subtle text-text-secondary hover:border-accent/50'
                    } ${!checked && full ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && full}
                      onChange={() => toggle(repo.full_name)}
                      className="mt-0.5 h-3.5 w-3.5 accent-accent"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-text-primary">{repo.name}</span>
                        {repo.language && (
                          <span className="text-[11px] text-text-muted">{repo.language}</span>
                        )}
                        {repo.stars > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-text-muted">
                            <Star className="h-3 w-3" />
                            {repo.stars}
                          </span>
                        )}
                        {repo.fork && <span className="text-[11px] text-text-muted">Fork</span>}
                        {repo.archived && (
                          <span className="text-[11px] text-text-muted">Archived</span>
                        )}
                      </span>
                      {repo.description && (
                        <span className="mt-0.5 line-clamp-2 block text-[11px] text-text-muted">
                          {repo.description}
                        </span>
                      )}
                      {repo.project_id && (
                        <span className="mt-1 inline-block rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                          In Career Database · {repo.project_label}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}
          {attachErrors.length > 0 && (
            <div role="alert" className="mt-3 space-y-1 text-xs text-red-500">
              {attachErrors.map((message) => (
                <p key={message} className="cursor-text select-text">
                  {message}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-elevated/40 px-5 py-3">
          <span className="text-[11px] text-text-muted">
            {slots > 0
              ? `${selected.length} of up to ${slots} selected`
              : 'Remove a document from your notes to attach repositories.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={attaching}
              onClick={onClose}
              className="inline-flex cursor-pointer select-none items-center rounded-lg px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selected.length === 0 || attaching}
              onClick={() => void attachSelected()}
              className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              {attaching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {selected.length > 1 ? `Attach ${selected.length} repositories` : 'Attach repository'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
