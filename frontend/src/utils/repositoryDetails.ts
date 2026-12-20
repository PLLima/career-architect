import type {
  GitHubRepository,
  RepositoryPatch,
  RepositorySuggestion,
} from '../api/githubTypes';
import { distinctOptions, yesNoFilter, type BrowseConfig } from './browse';

/**
 * The public details of a GitHub repository (name, description, website,
 * topics): what was suggested for each, what the user picked, and how the
 * repository list is searched, filtered and sorted.
 */

/** GitHub's limits. */
export const REPOSITORY_LIMITS = { name: 100, description: 350, topics: 20 } as const;

export type RepositoryField = 'description' | 'topics' | 'homepage' | 'name';

export const REPOSITORY_FIELDS: ReadonlyArray<{ key: RepositoryField; label: string }> = [
  { key: 'description', label: 'Description' },
  { key: 'topics', label: 'Topics' },
  { key: 'homepage', label: 'Website' },
  { key: 'name', label: 'Name' },
];

/** The values being edited for one repository. */
export type RepositoryDraft = Required<RepositoryPatch>;

/** Suggestions by `owner/name`. */
export type SuggestionMap = Readonly<Record<string, RepositorySuggestion>>;

/** Today's values with the suggestions in place; suggested topics join the current ones. */
export function draftFrom(
  repo: GitHubRepository,
  suggestion: RepositorySuggestion | undefined,
): RepositoryDraft {
  return {
    name: suggestion?.name || repo.name,
    description: suggestion?.description || repo.description,
    homepage: suggestion?.homepage || repo.homepage,
    topics: [...new Set([...repo.topics, ...(suggestion?.topics ?? [])])].slice(
      0,
      REPOSITORY_LIMITS.topics,
    ),
  };
}

/** Whether `draft` would change `field` on GitHub. */
export function fieldChanged(
  repo: GitHubRepository,
  draft: RepositoryDraft,
  field: RepositoryField,
): boolean {
  if (field === 'topics') {
    return [...draft.topics].sort().join(' ') !== [...repo.topics].sort().join(' ');
  }
  return draft[field].trim() !== repo[field].trim();
}

/** Every suggestion starts picked except a new name, which changes the address. */
export function defaultPicks(
  repo: GitHubRepository,
  draft: RepositoryDraft,
): ReadonlySet<RepositoryField> {
  return new Set(
    REPOSITORY_FIELDS.map(({ key }) => key).filter(
      (key) => key !== 'name' && fieldChanged(repo, draft, key),
    ),
  );
}

/** The picked fields that change something, as GitHub should receive them. */
export function buildPatch(
  repo: GitHubRepository,
  draft: RepositoryDraft,
  picks: ReadonlySet<RepositoryField>,
): RepositoryPatch {
  const applies = (field: RepositoryField) => picks.has(field) && fieldChanged(repo, draft, field);
  return {
    ...(applies('description') && { description: draft.description.trim() }),
    ...(applies('topics') && { topics: draft.topics }),
    ...(applies('homepage') && { homepage: draft.homepage.trim() }),
    ...(applies('name') && { name: draft.name.trim() }),
  };
}

/** Why `draft` cannot be sent as it is, or an empty string. */
export function patchProblem(patch: RepositoryPatch): string {
  if (patch.name !== undefined && !/^[A-Za-z0-9._-]{1,100}$/.test(patch.name)) {
    return 'A name can only hold letters, digits, “-”, “_” and “.”.';
  }
  if ((patch.description?.length ?? 0) > REPOSITORY_LIMITS.description) {
    return `The description is longer than ${REPOSITORY_LIMITS.description} characters.`;
  }
  if (patch.homepage && !/^https?:\/\//i.test(patch.homepage)) {
    return 'The website must start with https://.';
  }
  return '';
}

/** How many of the repository's details have a suggestion waiting. */
export function suggestionCount(
  repo: GitHubRepository,
  suggestion: RepositorySuggestion | undefined,
): number {
  const draft = draftFrom(repo, suggestion);
  return REPOSITORY_FIELDS.filter(({ key }) => fieldChanged(repo, draft, key)).length;
}

const STORAGE_KEY = 'career-architect:repository-suggestions:v1';

/** Suggestions made earlier in this session, so reopening the view keeps them. */
export function loadSuggestions(): SuggestionMap {
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as SuggestionMap)
      : {};
  } catch {
    return {};
  }
}

export function saveSuggestions(suggestions: SuggestionMap): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(suggestions));
  } catch {
    // Storage full or disabled: the suggestions still last while the view is open.
  }
}

export function repositorySearchText(repo: GitHubRepository): string {
  return [
    repo.name,
    repo.description,
    repo.homepage,
    repo.language,
    repo.project_label,
    ...repo.topics,
  ].join(' ');
}

const MISSING: ReadonlyArray<{
  value: string;
  label: string;
  isMissing: (repo: GitHubRepository) => boolean;
}> = [
  { value: 'description', label: 'No description', isMissing: (repo) => !repo.description.trim() },
  { value: 'topics', label: 'No topics', isMissing: (repo) => repo.topics.length === 0 },
  { value: 'homepage', label: 'No website', isMissing: (repo) => !repo.homepage.trim() },
];

export const REPOSITORY_BROWSE_CONFIG: BrowseConfig<GitHubRepository, SuggestionMap> = {
  filters: [
    {
      key: 'suggestions',
      label: 'Suggestions',
      allLabel: 'Any status',
      options: () => [
        { value: 'ready', label: 'To review' },
        { value: 'done', label: 'Nothing to change' },
        { value: 'none', label: 'Not asked yet' },
      ],
      matches: (repo, value, suggestions) => {
        const suggestion = suggestions[repo.full_name];
        const status = !suggestion
          ? 'none'
          : suggestionCount(repo, suggestion) > 0
            ? 'ready'
            : 'done';
        return status === value;
      },
    },
    {
      key: 'missing',
      label: 'Missing',
      allLabel: 'Anything',
      options: () => MISSING.map(({ value, label }) => ({ value, label })),
      matches: (repo, value) =>
        MISSING.some((entry) => entry.value === value && entry.isMissing(repo)),
    },
    {
      key: 'language',
      label: 'Language',
      allLabel: 'All languages',
      options: (repos) =>
        distinctOptions(repos, ({ language }) => [{ value: language, label: language }]),
      matches: (repo, value) => repo.language === value,
    },
    {
      key: 'topic',
      label: 'Topic',
      allLabel: 'All topics',
      options: (repos) =>
        distinctOptions(repos, ({ topics }) =>
          topics.map((topic) => ({ value: topic, label: topic })),
        ),
      matches: (repo, value) => repo.topics.includes(value),
    },
    yesNoFilter(
      'project',
      'Career Database',
      'Any',
      (repo) => Boolean(repo.project_id),
      'Linked to a project',
      'Not linked',
    ),
    yesNoFilter('fork', 'Type', 'All types', (repo) => repo.fork, 'Forks', 'My own'),
    yesNoFilter('archived', 'State', 'Any state', (repo) => repo.archived, 'Archived', 'Active'),
  ],
  sorts: [
    {
      key: 'pushed',
      label: 'Last updated',
      defaultDir: 'desc',
      value: (repo) => repo.pushed_at || null,
    },
    { key: 'name', label: 'Name', defaultDir: 'asc', value: (repo) => repo.name },
    { key: 'stars', label: 'Stars', defaultDir: 'desc', value: (repo) => repo.stars },
    {
      key: 'created',
      label: 'Created',
      defaultDir: 'desc',
      value: (repo) => repo.created_at || null,
    },
  ],
};
