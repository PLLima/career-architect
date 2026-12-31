import { describe, expect, it } from 'vitest';
import type { ArchivedDocument } from '../api/profileTypes';
import { APPLICATION_BROWSE } from '../components/applications/applicationBrowse';
import { DOCUMENT_BROWSE } from '../components/database/documentBrowse';
import { MEDIA_BROWSE_CONFIG } from '../components/database/mediaBrowse';
import { SECTION_BROWSE_CONFIG } from '../components/database/sectionBrowse';
import { JOB_BROWSE } from '../components/digest/jobBrowse';
import { SITE_BROWSE } from '../components/digest/searchBrowse';
import { SOURCE_BROWSE } from '../components/digest/sourceBrowse';
import { type FilterDef, type SortDirection, browseItems, choiceSort } from './browse';
import { LINKEDIN_BROWSE_CONFIG } from './linkedinBrowse';
import { REPOSITORY_BROWSE_CONFIG } from './repositoryDetails';

interface Menu {
  key: string;
  label: string;
  day?: unknown;
}

/** Tiles above a list show its parts, so that filter is in no menu. */
const withoutParts = <T extends { filters: (Menu & { scope?: boolean })[] }>(list: T): T => ({
  ...list,
  filters: list.filters.filter(({ scope }) => !scope),
});

const LISTS: Record<string, { filters: Menu[]; sorts: Menu[] }> = {
  ...SECTION_BROWSE_CONFIG,
  applications: APPLICATION_BROWSE,
  documents: DOCUMENT_BROWSE,
  media: MEDIA_BROWSE_CONFIG,
  linkedin: LINKEDIN_BROWSE_CONFIG,
  repositories: REPOSITORY_BROWSE_CONFIG,
  foundJobs: withoutParts(JOB_BROWSE),
  sources: withoutParts(SOURCE_BROWSE),
  sites: withoutParts(SITE_BROWSE),
};

/** Filters whose sort has a name that says more than theirs. */
const SORTED_AS: Record<string, string[]> = {
  Situation: ['Whose turn it is'],
  'Linked skill': ['Linked skills'],
  'Start year': ['Start date'],
  Usage: ['Times linked'],
  Year: ['Most recent', 'Date'],
};
/** An entry has several of these at once, so none of them says where it belongs. */
const SEVERAL_AT_ONCE = ['Missing', 'Skill', 'Topic', 'Used in'];

describe('the menus of every list', () => {
  it.each(Object.entries(LISTS))('can sort %s by whatever filters them', (_name, list) => {
    const sorts = list.sorts.map(({ label }) => label);
    const unsorted = list.filters
      .filter(({ label, day }) => !day && !SEVERAL_AT_ONCE.includes(label))
      .map(({ label }) => label)
      .filter((label) => ![label, ...(SORTED_AS[label] ?? [])].some((name) => sorts.includes(name)));
    expect(unsorted).toEqual([]);
  });

  it.each(Object.entries(LISTS))('names each order of %s once', (_name, list) => {
    for (const menu of [list.filters, list.sorts]) {
      expect(new Set(menu.map(({ label }) => label)).size).toBe(menu.length);
      expect(new Set(menu.map(({ key }) => key)).size).toBe(menu.length);
    }
  });
});

describe('the order of a list by its choices', () => {
  const size: FilterDef<string, null> = {
    key: 'size',
    label: 'Size',
    allLabel: 'Any size',
    options: () => ['small', 'large'].map((value) => ({ value, label: value })),
    matches: (item, value) => item === value,
  };

  it('is that of the filter, and what fits none of them comes last', () => {
    const list = { filters: [size], sorts: [choiceSort(size)] };
    const sorted = (sortDir: SortDirection) =>
      browseItems(list, ['?', 'large', 'small'], { filters: {}, sortBy: 'size', sortDir }, null);
    expect(sorted('asc')).toEqual(['small', 'large', '?']);
    expect(sorted('desc')).toEqual(['large', 'small', '?']);
  });

  it('has the saved documents that got furthest first, and those without an application last', () => {
    const saved = (id: string, ...applications: [stage: string, state: string][]) =>
      ({
        id,
        applications: applications.map(([stage, state]) => ({ stage, state })),
      }) as unknown as ArchivedDocument;
    const documents = [
      saved('cv'),
      saved('sent', ['documents', 'waiting']),
      saved('both', ['documents', 'rejected'], ['interview', 'to_do']),
      saved('new', ['preparation', 'to_do']),
    ];
    const sorted = (sortDir: SortDirection) =>
      browseItems(DOCUMENT_BROWSE, documents, { filters: {}, sortBy: 'application', sortDir }, null)
        .map(({ id }) => id);
    expect(sorted('desc')).toEqual(['both', 'sent', 'new', 'cv']);
    expect(sorted('asc')).toEqual(['new', 'sent', 'both', 'cv']);
  });
});
