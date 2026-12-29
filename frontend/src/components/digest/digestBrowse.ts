import type {
  DigestSource,
  FoundJob,
  JobDecision,
  PreparedSearch,
} from '../../api/digestTypes';
import {
  type BrowseConfig,
  type FilterDef,
  type SortDef,
  choiceSort,
  distinctOptions,
  yesNoFilter,
} from '../../utils/browse';
import { optionsOf } from '../applications/applicationMeta';
import {
  FIT_LABELS,
  GROUP_LABELS,
  JOB_PARTS,
  LEVEL_LABELS,
  SOURCE_GROUPS,
  dayOfJob,
  fitLabel,
  isInPart,
} from './digestMeta';

/** A filter by the names an item has, of which there can be several. */
const byNames = <T, C>(
  key: string,
  label: string,
  allLabel: string,
  read: (item: T, ctx: C) => readonly string[],
): FilterDef<T, C> => ({
  key,
  label,
  allLabel,
  options: (items, ctx) =>
    distinctOptions(items, (item) => read(item, ctx).map((name) => ({ value: name, label: name }))),
  matches: (item, value, ctx) => read(item, ctx).includes(value),
});

/** The order by the first of these names; an item without one comes last. */
const sortByNames = <T, C>(
  { key, label }: FilterDef<T, C>,
  read: (item: T, ctx: C) => readonly string[],
): SortDef<T, C> => ({
  key,
  label,
  value: (item, ctx) => read(item, ctx)[0] || null,
  defaultDir: 'asc',
});

// -- Jobs -----------------------------------------------------------------------------------------

export interface JobContext {
  /** The names of the lists that the jobs were found in, by key. */
  sourceNames: ReadonlyMap<string, string>;
  /**
   * Jobs decided on since the list was filtered last, with what was decided before: they stay
   * where they are, so that it can be undone there.
   */
  justDecided: ReadonlyMap<string, JobDecision>;
}

/** The filter that tiles above the list show, instead of a menu. */
export const PART_FILTER = 'part';

const NAMES = {
  field: ({ fields }: FoundJob) => fields,
  country: ({ countries }: FoundJob) => countries,
  source: ({ sources }: FoundJob, { sourceNames }: JobContext) =>
    sources.map((key) => sourceNames.get(key) ?? key),
  company: ({ company }: FoundJob) => [company],
};
const FIELD = byNames<FoundJob, JobContext>('field', 'Field', 'All fields', NAMES.field);
const COUNTRY = byNames<FoundJob, JobContext>('country', 'Country', 'All countries', NAMES.country);
const SOURCE = byNames<FoundJob, JobContext>('source', 'Found at', 'All lists', NAMES.source);
const COMPANY = byNames<FoundJob, JobContext>('company', 'Company', 'All companies', NAMES.company);
const LEVEL: FilterDef<FoundJob, JobContext> = {
  key: 'level',
  label: 'Kind of job',
  allLabel: 'All kinds',
  options: () => optionsOf(LEVEL_LABELS),
  matches: ({ level }, value) => level === value,
};

export const JOB_BROWSE: BrowseConfig<FoundJob, JobContext> = {
  filters: [
    {
      key: PART_FILTER,
      label: 'Part of the list',
      allLabel: JOB_PARTS[''],
      scope: true,
      unset: (job, { justDecided }) => isInPart(job, '') || justDecided.has(job.id),
      options: () => optionsOf(JOB_PARTS).filter(({ value }) => value),
      matches: (job, value, { justDecided }) => isInPart(job, value) || justDecided.has(job.id),
    },
    {
      key: 'fit',
      label: 'Fit',
      allLabel: 'All fits',
      options: () => optionsOf(FIT_LABELS),
      matches: ({ fit }, value) => fit.level === value,
    },
    FIELD,
    COUNTRY,
    LEVEL,
    COMPANY,
    SOURCE,
  ],
  sorts: [
    { key: 'fit', label: 'Fit', value: ({ fit }) => fit.score, defaultDir: 'desc' },
    { key: 'day', label: 'Day posted', value: dayOfJob, defaultDir: 'desc' },
    sortByNames(COMPANY, NAMES.company),
    { key: 'title', label: 'Job title', value: ({ title }) => title || null, defaultDir: 'asc' },
    choiceSort(LEVEL),
    sortByNames(FIELD, NAMES.field),
    sortByNames(COUNTRY, NAMES.country),
    sortByNames(SOURCE, NAMES.source),
  ],
};

/** The text a search looks in. */
export const jobText = (job: FoundJob): string =>
  [
    job.title,
    job.company,
    ...job.places,
    ...job.countries,
    ...job.fields,
    job.contract,
    job.workplace,
    LEVEL_LABELS[job.level],
    fitLabel(job.fit),
    ...job.notes,
  ].join(' ');

/** The newest first, which is the order of jobs that are alike in the chosen one. */
export const newestFirst = (jobs: readonly FoundJob[]): FoundJob[] =>
  [...jobs].sort((one, other) => dayOfJob(other).localeCompare(dayOfJob(one)));

// -- Lists of jobs ----------------------------------------------------------------------------------

const GROUP: FilterDef<DigestSource, null> = {
  key: 'group',
  label: 'Group',
  allLabel: 'All groups',
  options: () => optionsOf(GROUP_LABELS),
  matches: ({ group }, value) => group === value,
};
const LAST_LOOK: FilterDef<DigestSource, null> = {
  key: 'look',
  label: 'Last look',
  allLabel: 'All results',
  options: () => [
    { value: 'problem', label: 'Not read, or only in part' },
    { value: 'read', label: 'Read' },
    { value: 'never', label: 'Not read yet' },
  ],
  matches: ({ status }, value) =>
    (status === 'read' || status === 'never' ? status : 'problem') === value,
};
const IN_USE = yesNoFilter<DigestSource, null>(
  'use',
  'In use',
  'In use or not',
  ({ is_on: isOn }) => isOn,
  'In use',
  'Not in use',
);

export const SOURCE_BROWSE: BrowseConfig<DigestSource, null> = {
  filters: [GROUP, IN_USE, LAST_LOOK],
  sorts: [
    {
      key: 'group',
      label: 'Group',
      value: ({ group }) => SOURCE_GROUPS.indexOf(group),
      defaultDir: 'asc',
    },
    { key: 'name', label: 'Name', value: ({ name }) => name, defaultDir: 'asc' },
    { key: 'fitting', label: 'Jobs that fit', value: ({ fitting }) => fitting, defaultDir: 'desc' },
    { key: 'read', label: 'Jobs read', value: ({ read }) => read, defaultDir: 'desc' },
    choiceSort(IN_USE),
    choiceSort(LAST_LOOK),
  ],
};

export const sourceText = ({ name, url, group, message }: DigestSource): string =>
  [name, url, GROUP_LABELS[group], message].join(' ');

// -- Prepared searches ----------------------------------------------------------------------------

const EVERYWHERE = 'Everywhere';
export const countryOfSearch = ({ country }: PreparedSearch): string => country || EVERYWHERE;

const SEARCH_NAMES = {
  site: ({ site }: PreparedSearch) => [site],
  field: ({ field }: PreparedSearch) => [field],
  country: (search: PreparedSearch) => [countryOfSearch(search)],
};
const SEARCH_FILTERS = [
  byNames<PreparedSearch, null>('site', 'Site', 'All sites', SEARCH_NAMES.site),
  byNames<PreparedSearch, null>('field', 'Field', 'All fields', SEARCH_NAMES.field),
  byNames<PreparedSearch, null>('country', 'Country', 'All countries', SEARCH_NAMES.country),
];

export const SEARCH_BROWSE: BrowseConfig<PreparedSearch, null> = {
  filters: SEARCH_FILTERS,
  sorts: SEARCH_FILTERS.map((filter) =>
    sortByNames(filter, SEARCH_NAMES[filter.key as keyof typeof SEARCH_NAMES]),
  ),
};

export const searchText = (search: PreparedSearch): string =>
  [search.site, search.field, countryOfSearch(search)].join(' ');
