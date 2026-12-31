import { describe, expect, it } from 'vitest';
import type { FoundJob } from '../../api/digestTypes';
import { makeFoundJob } from '../../test/digest';
import { availableFilters, browseItems, matchesSearch } from '../../utils/browse';
import { today } from '../../utils/days';
import { namesBehind } from '../../utils/jobNames';
import { JOB_BROWSE, bestFirst, jobText } from './jobBrowse';

const CTX = { justDecided: new Map() };
const job = (id: string, patch: Partial<FoundJob> = {}) =>
  makeFoundJob({ id, title: id, open: [], ...patch });

const JOBS = [
  job('a', {
    posted_at: today(),
    works: 'remote',
    contracts: ['permanent', 'fixed_term'],
    hours: ['part_time'],
    pay: { least: 10, most: 12, currency: 'EUR', per: 'hour' },
    starts: 'now',
    lasts: { least: 6, most: 6 },
    experience: 3,
  }),
  job('b', {
    posted_at: '2020-01-01',
    works: 'hybrid',
    contracts: ['fixed_term'],
    hours: ['full_time'],
    pay: { least: 40_000, most: 50_000, currency: 'EUR', per: 'year' },
    starts: '2027-04',
    lasts: { least: 13, most: 24 },
    experience: 0,
    where: [{ country: 'Brazil', region: 'Bahia' }],
    open: ['region'],
  }),
  job('c', { posted_at: '2020-01-01', starts: '2027-03', where: [{ country: 'France', region: '' }] }),
];

const found = (filters: Record<string, string>) =>
  browseItems(JOB_BROWSE, JOBS, { filters, sortBy: 'title', sortDir: 'asc' }, CTX).map(({ id }) => id);
const sorted = (sortBy: string, sortDir: 'asc' | 'desc' = 'asc') =>
  browseItems(JOB_BROWSE, JOBS, { filters: {}, sortBy, sortDir }, CTX).map(({ id }) => id);

describe('the filters of found jobs', () => {
  it.each([
    ['posted', '7', ['a']],
    ['works', 'remote', ['a']],
    ['contract', 'fixed_term', ['a', 'b']],
    ['hours', 'full_time', ['b']],
    ['pay', 'open', ['c']],
    ['start', '2027-04', ['b']],
    ['length', '4', ['a']],
    ['length', '13', ['b']],
    ['experience', '0', ['b']],
    ['experience', '3', ['a', 'b']],
    ['region', 'Brazil: Bahia', ['b']],
    ['open', 'yes', ['b']],
  ])('%s %s', (key, value, expected) => {
    expect(found({ [key]: value })).toEqual(expected);
  });

  it('offer the months in their order, with their names', () => {
    const start = availableFilters(JOB_BROWSE, JOBS, { filters: {}, sortBy: '', sortDir: 'asc' }, CTX).find(
      ({ def }) => def.key === 'start',
    );
    expect(start?.options?.map(({ label }) => label)).toEqual([
      'Right away',
      'March 2027',
      'April 2027',
    ]);
  });
});

describe('the companies of found jobs', () => {
  const BRANCHES = [
    job('south', {
      title: 'Internship - Data Engineer - Nantes, France - SOM',
      shown_title: 'Data Engineer',
      company: 'SOM - ORTEX GROUP',
      shown_company: 'SOM',
      company_group: 'Ortex',
    }),
    job('other', { company: 'Ortex Labs' }),
    job('head', { company: 'ORTEX', shown_company: 'Ortex', company_group: 'Ortex' }),
    // The list had "121 jobs" in the place of the name.
    job('nobody', { company: '121 jobs', shown_company: '', company_group: '' }),
  ];
  const ALL = { filters: {}, sortBy: 'company', sortDir: 'asc' } as const;
  const names = (filters: Record<string, string>, jobs = BRANCHES) =>
    browseItems(JOB_BROWSE, jobs, { ...ALL, filters }, CTX).map(({ id }) => id);
  const options = (jobs = BRANCHES) =>
    availableFilters(JOB_BROWSE, jobs, ALL, CTX).find(({ def }) => def.key === 'company')?.options;

  it('are one entry each, with their number of jobs and every name of their branches', () => {
    expect(options()).toEqual([
      {
        value: 'Ortex',
        label: 'Ortex',
        detail: '2 jobs',
        keywords: ['Ortex', 'SOM', 'SOM - ORTEX GROUP', 'ORTEX'],
      },
      { value: 'Ortex Labs', label: 'Ortex Labs', detail: '1 job', keywords: ['Ortex Labs'] },
    ]);
    expect(names({ company: 'Ortex' })).toEqual(['head', 'south']);
  });

  it('keep their branches together in the order by company, and nobody comes last', () => {
    expect(names({})).toEqual(['head', 'south', 'other', 'nobody']);
  });

  it('are found by the words of the list and by the tidy ones', () => {
    for (const query of ['data engineer', 'nantes som', 'ortex group', 'ortex']) {
      expect(matchesSearch(jobText(BRANCHES[0]), query)).toBe(true);
    }
  });

  it('are those of the list while nobody tidied them', () => {
    const plain = BRANCHES.slice(0, 2).map((one) => ({
      ...one,
      shown_title: undefined,
      shown_company: undefined,
      company_group: undefined,
    }));
    expect(options(plain)?.map(({ label }) => label)).toEqual(['Ortex Labs', 'SOM - ORTEX GROUP']);
    expect(namesBehind(plain[0]).every(({ text }) => text === '')).toBe(true);
  });
});

describe('the order of found jobs', () => {
  it.each([
    ['pay', 'desc', ['b', 'a', 'c']],
    ['start', 'asc', ['a', 'c', 'b']],
    ['length', 'asc', ['a', 'b', 'c']],
    ['experience', 'asc', ['b', 'a', 'c']],
    ['works', 'asc', ['b', 'a', 'c']],
    ['open', 'desc', ['b', 'a', 'c']],
    ['region', 'asc', ['b', 'a', 'c']],
  ] as const)('%s %s, and what does not say it last', (key, dir, expected) => {
    expect(sorted(key, dir)).toEqual(expected);
  });

  it('has the best fit first among jobs of one day', () => {
    const jobs = [
      job('weak', { fit: { score: 20, level: 'weak' } }),
      job('strong', { fit: { score: 90, level: 'strong' } }),
      job('new', { fit: { score: 20, level: 'weak' }, posted_at: today() }),
    ];
    const newest = { filters: {}, sortBy: 'posted', sortDir: 'desc' } as const;
    expect(
      browseItems(JOB_BROWSE, bestFirst(jobs), newest, CTX).map(({ id }) => id),
    ).toEqual(['new', 'strong', 'weak']);
  });

  it('can be searched by every term a card shows', () => {
    const text = jobText(JOBS[0]);
    for (const query of ['remote', 'fixed-term', 'part-time', '€12 an hour', 'right away', 'occitanie']) {
      expect(matchesSearch(text, query)).toBe(true);
    }
  });
});
