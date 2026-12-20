import { describe, expect, it } from 'vitest';
import { browseItems, defaultState } from './browse';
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

  it('measures each skill on its own', () => {
    expect(overLimit({ key: 'a', label: 'A', text: 'abc' })).toBe(0);
    expect(overLimit(entries[1].fields[0])).toBe(5);
    expect(overLimit(entries[2].fields[1])).toBe(1);
  });
});
