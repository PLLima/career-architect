import { Database, FolderGit2, Loader2, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { GitHubRepository } from '../../api/githubTypes';
import { errorMessage } from '../../utils/errorMessage';
import { choiceCardClass } from '../ui/choiceCard';
import { primaryButtonClass, quietButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';
import { Pill } from '../ui/Pill';

interface GitHubImportDialogProps {
  api: StudioApiClient;
  /** How many more documents the notes can take. */
  slots: number;
  /** The `owner/name` of a link in the notes, which can be somebody else's. */
  linked?: string;
  /** Attach the chosen repositories' briefs as Markdown files. */
  onAttach: (files: File[]) => void;
  onClose: () => void;
}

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

const isSame = (left: string, right: string): boolean => left.toLowerCase() === right.toLowerCase();

/** What is known of a repository that is not in the list of the account. */
const repositoryFromLink = (fullName: string): GitHubRepository => ({
  name: fullName,
  full_name: fullName,
  description: 'From the link in your notes',
  html_url: `https://github.com/${fullName}`,
  homepage: '',
  language: '',
  topics: [],
  stars: 0,
  fork: false,
  archived: false,
  created_at: '',
  pushed_at: '',
  project_id: null,
  project_label: '',
});

/**
 * Picks public GitHub repositories to attach to the Career Intake notes: each
 * becomes a Markdown file (metadata + README) the assistant drafts a project
 * from, going through the usual review, masking and duplicate checks.
 */
export function GitHubImportDialog({
  api,
  slots,
  linked = '',
  onAttach,
  onClose,
}: GitHubImportDialogProps) {
  const [repositories, setRepositories] = useState<GitHubRepository[] | null>(null);
  const [username, setUsername] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showForks, setShowForks] = useState(false);
  const [selected, setSelected] = useState<string[]>(linked && slots > 0 ? [linked] : []);
  const [attaching, setAttaching] = useState(false);
  const [attachErrors, setAttachErrors] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .fetchGitHubRepositories(controller.signal)
      .then((res) => {
        setUsername(res.username);
        const own = res.repositories.find((repo) => isSame(repo.full_name, linked));
        setRepositories(
          linked
            ? // First, so that it is seen without a search.
              [
                own ?? repositoryFromLink(linked),
                ...res.repositories.filter((repo) => repo !== own),
              ]
            : res.repositories,
        );
        if (own) {
          setSelected((prev) =>
            prev.map((name) => (isSame(name, own.full_name) ? own.full_name : name)),
          );
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(errorMessage(err, 'Could not load your GitHub repositories.'));
          setRepositories(linked ? [repositoryFromLink(linked)] : []);
        }
      });
    return () => controller.abort();
  }, [api, linked]);

  const forkCount = repositories?.filter((repo) => repo.fork).length ?? 0;
  const visible = useMemo(
    () =>
      (repositories ?? []).filter(
        (repo) =>
          (showForks || !repo.fork || isSame(repo.full_name, linked)) &&
          repositoryMatches(repo, query),
      ),
    [repositories, showForks, query, linked],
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
          return { fullName, error: `${fullName}: ${errorMessage(err, 'could not be read')}` };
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
    <DialogFrame
      testId="github-import-dialog"
      icon={FolderGit2}
      widthClass="max-w-xl"
      title={`Import from GitHub${username ? ` · ${username}` : ''}`}
      description="Each repository is attached to your notes as a Markdown file (description, languages, topics and README). Click Draft Entry to turn them into projects."
      onClose={onClose}
      canClose={!attaching}
      footer={
        <>
          <span className="mr-auto text-[11px] text-text-muted">
            {slots > 0
              ? `${selected.length} of up to ${slots} selected`
              : 'Remove a document from your notes to attach repositories.'}
          </span>
          <button type="button" disabled={attaching} onClick={onClose} className={quietButtonClass}>
            Cancel
          </button>
          <button
            type="button"
            disabled={selected.length === 0 || attaching}
            onClick={() => void attachSelected()}
            className={primaryButtonClass}
          >
            {attaching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {selected.length > 1 ? `Attach ${selected.length} repositories` : 'Attach repository'}
          </button>
        </>
      }
    >
      {!loadError && repositories && repositories.length > 0 && (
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

      <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {loadError && (
          <p role="alert" className="mb-3 cursor-text select-text text-xs text-danger">
            {loadError}
          </p>
        )}
        {!repositories ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading repositories…
          </p>
        ) : visible.length === 0 ? (
          !loadError && (
            <p className="cursor-text select-text text-xs text-text-muted">
              {repositories.length === 0
                ? 'This account has no public repositories.'
                : 'No repository matches the search.'}
            </p>
          )
        ) : (
          <fieldset className="space-y-1.5">
            <legend className="sr-only">Repositories</legend>
            {visible.map((repo) => {
              const checked = selected.includes(repo.full_name);
              return (
                <label
                  key={repo.full_name}
                  className={`items-start ${choiceCardClass(checked, !checked && full)}`}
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
                      <span className="mt-1 block *:cursor-pointer *:select-none">
                        <Pill icon={Database}>
                          {`In Career Database · ${repo.project_label}`}
                        </Pill>
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}
        {attachErrors.length > 0 && (
          <div role="alert" className="mt-3 space-y-1 text-xs text-danger">
            {attachErrors.map((message) => (
              <p key={message} className="cursor-text select-text">
                {message}
              </p>
            ))}
          </div>
        )}
      </div>
    </DialogFrame>
  );
}
