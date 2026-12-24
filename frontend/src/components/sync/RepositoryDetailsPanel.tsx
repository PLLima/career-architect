import { Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  GitHubRepository,
  RepositoryPatch,
  UpdateRepositoryResponse,
} from '../../api/githubTypes';
import type { GeminiTier, LLMProvider } from '../../api/types';
import { useBrowse } from '../../hooks/useBrowse';
import { errorMessage } from '../../utils/errorMessage';
import { parseStudioError } from '../../utils/errorDisplay';
import { modelChoiceFields } from '../../utils/modelChoice';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import {
  REPOSITORY_BROWSE_CONFIG,
  loadSuggestions,
  repositorySearchText,
  saveSuggestions,
  type SuggestionMap,
} from '../../utils/repositoryDetails';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { SortControls } from '../ui/SortControls';
import { RepositoryDetailsCard } from './RepositoryDetailsCard';
import { panelCard, secondaryButton } from './syncStyles';

interface RepositoryDetailsPanelProps {
  api: StudioApiClient;
  /** The public repositories; null while they load. */
  repos: GitHubRepository[] | null;
  provider?: LLMProvider;
  geminiTier?: GeminiTier | null;
  canPublish: boolean;
  publishHint: string;
  onUpdated: (previous: GitHubRepository, result: UpdateRepositoryResponse) => void;
  onError: (message: string) => void;
}

const NO_REPOS: GitHubRepository[] = [];

const ownerOf = (repo: GitHubRepository) => repo.full_name.split('/')[0];

/**
 * The public repositories and how each presents itself on GitHub: suggestions
 * are written on request, and only what the user picks and confirms is sent.
 */
export function RepositoryDetailsPanel({
  api,
  repos,
  provider,
  geminiTier,
  canPublish,
  publishHint,
  onUpdated,
  onError,
}: RepositoryDetailsPanelProps) {
  const [suggestions, setSuggestions] = useState<SuggestionMap>(loadSuggestions);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [queue, setQueue] = useState<{ current: string; done: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => saveSuggestions(suggestions), [suggestions]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const browse = useBrowse({
    items: repos ?? NO_REPOS,
    config: REPOSITORY_BROWSE_CONFIG,
    ctx: suggestions,
    searchText: repositorySearchText,
    initialPageSize: PAGE_SIZE_OPTIONS[0],
  });

  const suggestFor = async (targets: GitHubRepository[]) => {
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      for (const [index, repo] of targets.entries()) {
        setQueue({ current: repo.full_name, done: index, total: targets.length });
        const suggestion = await api.suggestGitHubRepository(
          ownerOf(repo),
          repo.name,
          modelChoiceFields({ provider, geminiTier }),
          controller.signal,
        );
        setSuggestions((prev) => ({ ...prev, [repo.full_name]: suggestion }));
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const { title, summary } = parseStudioError(
          errorMessage(err, 'The suggestions could not be written.'),
        );
        onError(`${title}: ${summary}`);
      }
    } finally {
      setQueue(null);
    }
  };

  const update = async (repo: GitHubRepository, patch: RepositoryPatch) => {
    try {
      const result = await api.updateGitHubRepository(ownerOf(repo), repo.name, patch);
      const { full_name: newName } = result.repository;
      setSuggestions((prev) => {
        const { [repo.full_name]: suggestion, ...rest } = prev;
        // What was applied is today's value now; the rest stays on offer.
        return suggestion
          ? {
              ...rest,
              [newName]: {
                ...suggestion,
                ...(patch.name !== undefined && { name: '' }),
                ...(patch.description !== undefined && { description: '' }),
                ...(patch.homepage !== undefined && { homepage: '' }),
                ...(patch.topics !== undefined && { topics: [] }),
              },
            }
          : prev;
      });
      setOpen((prev) => new Set([...prev].map((name) => (name === repo.full_name ? newName : name))));
      onUpdated(repo, result);
    } catch (err) {
      onError(errorMessage(err, 'GitHub refused the change.'));
    }
  };

  const toSuggest = browse.pageItems.filter((repo) => !suggestions[repo.full_name]);

  return (
    <section aria-labelledby="github-repositories-title" className={panelCard}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3
            id="github-repositories-title"
            className="cursor-text select-text text-sm font-semibold text-text-primary"
          >
            Repository Details
          </h3>
          <p className="mt-0.5 cursor-text select-text text-[11px] text-text-muted">
            How your repositories present themselves on GitHub. Open one to get a suggested
            description, topics, website and name, then pick what to apply.
          </p>
        </div>
        {queue ? (
          <div role="status" className="flex items-center gap-2 text-[11px] text-text-secondary">
            Writing suggestions ({queue.done + 1} of {queue.total})…
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className={secondaryButton}
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          </div>
        ) : (
          toSuggest.length > 0 && (
            <button
              type="button"
              onClick={() => void suggestFor(toSuggest)}
              className={secondaryButton}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Suggest for {toSuggest.length === 1 ? 'this one' : `these ${toSuggest.length}`}
            </button>
          )
        )}
      </div>

      {!repos ? (
        <p className="text-xs text-text-muted">Loading repositories…</p>
      ) : repos.length === 0 ? (
        <p className="cursor-text select-text text-xs text-text-muted">
          You have no public repositories yet.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h4 className="cursor-text select-text text-xs font-semibold text-text-primary">
              Repositories ({browse.visible.length})
            </h4>
            <SortControls {...browse.sortProps} />
          </div>
          <BrowseBar itemNoun="repositories" {...browse.barProps} />
          {browse.visible.length === 0 ? (
            <p className="cursor-text select-text text-xs text-text-muted">
              No repository matches your search.
            </p>
          ) : (
            <ul className="space-y-2">
              {browse.pageItems.map((repo) => (
                <RepositoryDetailsCard
                  key={repo.full_name}
                  repo={repo}
                  suggestion={suggestions[repo.full_name]}
                  expanded={open.has(repo.full_name)}
                  onToggle={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(repo.full_name)) {
                        next.add(repo.full_name);
                      }
                      return next;
                    })
                  }
                  suggesting={queue?.current === repo.full_name}
                  suggestDisabled={queue !== null}
                  onSuggest={() => void suggestFor([repo])}
                  canPublish={canPublish}
                  publishHint={publishHint}
                  onUpdate={(patch) => update(repo, patch)}
                />
              ))}
            </ul>
          )}
          {browse.visible.length > PAGE_SIZE_OPTIONS[0] && (
            <PaginationControls
              label="Repository pages"
              itemNoun="repositories"
              {...browse.paginationProps}
            />
          )}
        </>
      )}
    </section>
  );
}
