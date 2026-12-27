import { describe, expect, it } from 'vitest';
import {
  availableFilters,
  availableSorts,
  browseItems,
  defaultState,
  fitToScope,
  scopeChanged,
} from './browse';
import {
  LINKEDIN_BROWSE_CONFIG,
  linkedInSearchText,
  overLimit,
  type LinkedInEntry,
} from './linkedinBrowse';

const entry = (title: string, position: number, overrides: Partial<LinkedInEntry> = {}): LinkedInEntry => ({
  id: title,
  title,
  subtitle: '',
  fields: [{ key: 'title', label: 'Title', text: title, limit: 5 }],
  media: [],
  date: '',
  organization: '',
  sectionLabel: 'Projects',
  position,
  ...overrides,
});

const entries = [
  entry('Beta', 0, { date: '2024-05', organization: 'Acme' }),
  entry('Alpha long', 1, { date: '2025-01', sectionLabel: 'Experience' }),
  entry('Gamma', 2, {
    fields: [
      { key: 'dates', label: 'Dates', text: 'x', info: true },
      { key: 'skills', label: 'Skills', text: 'C\nRust', pills: ['C', 'Rust'], limit: 3 },
    ],
  }),
];
const ctx = { needsCopy: (item: LinkedInEntry) => item.title === 'Beta' };
const titles = (filters: Record<string, string>, sortBy = 'order') =>
  browseItems(
    LINKEDIN_BROWSE_CONFIG,
    entries,
    { ...defaultState(LINKEDIN_BROWSE_CONFIG), filters, sortBy },
    ctx,
  ).map((item) => item.title);

describe('LinkedIn browsing', () => {
  it('filters by copy status, section, organization, skill, year and length', () => {
    expect(titles({ status: 'update' })).toEqual(['Beta']);
    expect(titles({ status: 'copied' })).toEqual(['Alpha long', 'Gamma']);
    expect(titles({ section: 'Experience' })).toEqual(['Alpha long']);
    expect(titles({ organization: 'Acme' })).toEqual(['Beta']);
    expect(titles({ skill: 'Rust' })).toEqual(['Gamma']);
    expect(titles({ year: '2025' })).toEqual(['Alpha long']);
    expect(titles({ limit: 'yes' })).toEqual(['Alpha long', 'Gamma']);
    for (const filter of LINKEDIN_BROWSE_CONFIG.filters) {
      expect(filter.options(entries, ctx).length).toBeGreaterThan(0);
    }
  });

  it('sorts by position, date, title and organization', () => {
    expect(titles({})).toEqual(['Beta', 'Alpha long', 'Gamma']);
    expect(titles({}, 'title')).toEqual(['Alpha long', 'Beta', 'Gamma']);
    expect(titles({}, 'organization')[0]).toBe('Beta');
    expect(titles({}, 'date')[2]).toBe('Gamma');
    expect(linkedInSearchText(entries[2])).toContain('Rust');
  });

  it('offers the filters and sort orders that fit the chosen section', () => {
    const list = [
      ...entries,
      entry('Delta', 3, { date: '2025-02', organization: 'Globex', sectionLabel: 'Experience' }),
      entry('All', 4, {
        sectionLabel: 'Skills',
        fields: [{ key: 'skills', label: 'Skills', text: 'C\nRust', pills: ['C', 'Rust'] }],
      }),
      entry('English', 5, { sectionLabel: 'Languages', fields: [] }),
      entry('French', 6, { sectionLabel: 'Languages', fields: [] }),
    ];
    const offered = (filters: Record<string, string>) => {
      const state = { ...defaultState(LINKEDIN_BROWSE_CONFIG), filters };
      return {
        filters: availableFilters(LINKEDIN_BROWSE_CONFIG, list, state, ctx).map(({ def }) => def.key),
        sorts: availableSorts(LINKEDIN_BROWSE_CONFIG, list, state, ctx).map(({ key }) => key),
      };
    };
    expect(offered({})).toEqual({
      filters: ['section', 'status', 'organization', 'skill', 'year', 'limit'],
      sorts: ['order', 'date', 'title', 'section', 'status', 'organization', 'limit'],
    });
    expect(offered({ section: 'Projects' })).toEqual({
      filters: ['section', 'status', 'skill', 'limit'],
      sorts: ['order', 'date', 'title', 'status', 'organization', 'limit'],
    });
    // Languages have no date or organization, and one block has nothing to narrow or sort.
    expect(offered({ section: 'Languages' })).toEqual({
      filters: ['section'],
      sorts: ['order', 'title'],
    });
    expect(offered({ section: 'Skills' })).toEqual({ filters: ['section'], sorts: [] });
    // The sort in use stays listed when the blocks change around it.
    const sortedByDate = {
      ...defaultState(LINKEDIN_BROWSE_CONFIG),
      filters: { section: 'Languages' },
      sortBy: 'date',
    };
    expect(
      availableSorts(LINKEDIN_BROWSE_CONFIG, list, sortedByDate, ctx).map(({ key }) => key),
    ).toEqual(['order', 'date', 'title']);
  });

  it('drops the choices that do not apply to the new section and keeps the others', () => {
    const before = {
      filters: { section: 'Projects', organization: 'Acme', year: '2024', limit: 'no' },
      sortBy: 'organization',
      sortDir: 'desc' as const,
    };
    const after = { ...before, filters: { ...before.filters, section: 'Experience' } };
    expect(scopeChanged(LINKEDIN_BROWSE_CONFIG, before, after)).toBe(true);
    expect(scopeChanged(LINKEDIN_BROWSE_CONFIG, before, { ...before, sortBy: 'date' })).toBe(false);
    expect(fitToScope(LINKEDIN_BROWSE_CONFIG, entries, after, ctx)).toEqual({
      filters: { section: 'Experience' },
      sortBy: 'order',
      sortDir: 'asc',
    });
    const kept = { ...before, filters: { section: 'Projects', limit: 'no', skill: '' } };
    expect(fitToScope(LINKEDIN_BROWSE_CONFIG, entries, kept, ctx)).toEqual({
      ...kept,
      filters: { section: 'Projects', limit: 'no' },
    });
  });

  it('measures each skill on its own', () => {
    expect(overLimit({ key: 'a', label: 'A', text: 'abc' })).toBe(0);
    expect(overLimit(entries[1].fields[0])).toBe(5);
    expect(overLimit(entries[2].fields[1])).toBe(1);
  });
});
