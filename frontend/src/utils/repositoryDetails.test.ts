import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitHubRepository, RepositorySuggestion } from '../api/githubTypes';
import { browseItems, defaultState } from './browse';
import {
  REPOSITORY_BROWSE_CONFIG,
  buildPatch,
  defaultPicks,
  draftFrom,
  loadSuggestions,
  patchProblem,
  repositorySearchText,
  saveSuggestions,
  suggestionCount,
} from './repositoryDetails';

const repo = (name: string, overrides: Partial<GitHubRepository> = {}): GitHubRepository => ({
  name,
  full_name: `ada/${name}`,
  description: 'Old',
  html_url: `https://github.com/ada/${name}`,
  homepage: '',
  language: 'Python',
  topics: ['math'],
  stars: 0,
  fork: false,
  archived: false,
  created_at: '2025-01-01',
  pushed_at: '2025-02-01',
  project_id: null,
  project_label: '',
  ...overrides,
});

const suggestion = (overrides: Partial<RepositorySuggestion> = {}): RepositorySuggestion => ({
  name: '',
  description: '',
  homepage: '',
  topics: [],
  reasons: {},
  warnings: [],
  has_releases: false,
  has_deployments: false,
  model_used: '',
  ...overrides,
});

describe('repository drafts', () => {
  const engine = repo('engine');

  it('joins suggested topics to the current ones and leaves a rename unpicked', () => {
    const draft = draftFrom(
      engine,
      suggestion({ name: 'new-engine', description: 'New', topics: ['cli', 'math'] }),
    );
    expect(draft.topics).toEqual(['math', 'cli']);
    expect([...defaultPicks(engine, draft)]).toEqual(['description', 'topics']);
    expect(buildPatch(engine, draft, defaultPicks(engine, draft))).toEqual({
      description: 'New',
      topics: ['math', 'cli'],
    });
    expect(buildPatch(engine, draft, new Set(['name', 'homepage']))).toEqual({ name: 'new-engine' });
    expect(suggestionCount(engine, suggestion())).toBe(0);
    expect(suggestionCount(engine, undefined)).toBe(0);
  });

  it('explains what GitHub would refuse', () => {
    expect(patchProblem({})).toBe('');
    expect(patchProblem({ name: 'a b' })).toContain('letters, digits');
    expect(patchProblem({ description: 'd'.repeat(351) })).toContain('350');
    expect(patchProblem({ homepage: 'my site' })).toContain('complete web address');
    expect(patchProblem({ homepage: '', name: 'ok' })).toBe('');
  });

  it('completes a website address typed without https://', () => {
    const typed = { ...draftFrom(engine, undefined), homepage: 'ada.dev' };
    expect(buildPatch(engine, typed, new Set(['homepage']))).toEqual({
      homepage: 'https://ada.dev',
    });
  });
});

describe('repository browsing', () => {
  const repos = [
    repo('a', { pushed_at: '2025-01-01', stars: 5, project_id: 'p' }),
    repo('b', { pushed_at: '', description: '', language: 'C++', topics: [], fork: true }),
    repo('c', { pushed_at: '2026-01-01', homepage: 'https://c.dev', archived: true, created_at: '' }),
  ];
  const suggestions = {
    'ada/a': suggestion({ description: 'New' }),
    'ada/c': suggestion(),
  };
  const names = (filters: Record<string, string>, sortBy = 'name') =>
    browseItems(
      REPOSITORY_BROWSE_CONFIG,
      repos,
      { ...defaultState(REPOSITORY_BROWSE_CONFIG), filters, sortBy },
      suggestions,
    ).map(({ name }) => name);

  it('filters by suggestion status, gaps, language, topic, link, type and state', () => {
    expect(names({ suggestions: 'ready' })).toEqual(['a']);
    expect(names({ suggestions: 'done' })).toEqual(['c']);
    expect(names({ suggestions: 'none' })).toEqual(['b']);
    expect(names({ missing: 'description' })).toEqual(['b']);
    expect(names({ missing: 'topics' })).toEqual(['b']);
    expect(names({ missing: 'homepage' }).sort()).toEqual(['a', 'b']);
    expect(names({ language: 'C++' })).toEqual(['b']);
    expect(names({ topic: 'math' }).sort()).toEqual(['a', 'c']);
    expect(names({ project: 'yes' })).toEqual(['a']);
    expect(names({ fork: 'yes' })).toEqual(['b']);
    expect(names({ archived: 'yes' })).toEqual(['c']);
    for (const filter of REPOSITORY_BROWSE_CONFIG.filters) {
      expect(filter.options(repos, suggestions).length).toBeGreaterThan(0);
    }
  });

  it('sorts by update, stars and creation, with unknown dates last', () => {
    expect(names({}, 'pushed')).toEqual(['c', 'a', 'b']);
    expect(names({}, 'stars')[0]).toBe('a');
    expect(names({}, 'created')[2]).toBe('c');
    expect(repositorySearchText(repos[2])).toContain('https://c.dev');
  });
});

describe('remembered suggestions', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('round-trips through the session and ignores unusable data', () => {
    expect(loadSuggestions()).toEqual({});
    saveSuggestions({ 'ada/a': suggestion() });
    expect(loadSuggestions()).toEqual({ 'ada/a': suggestion() });
    for (const broken of ['[1]', '{', 'null']) {
      window.sessionStorage.setItem('career-architect:repository-suggestions:v1', broken);
      expect(loadSuggestions()).toEqual({});
    }
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => saveSuggestions({})).not.toThrow();
    full.mockRestore();
  });
});
