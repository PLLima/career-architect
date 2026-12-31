import type { FoundJob, JobDecision } from '../../api/digestTypes';
import { type BrowseConfig, type FilterDef, choiceSort } from '../../utils/browse';
import { FIT_LABELS, fitLabel } from '../../utils/fitLabels';
import { optionsOf } from '../applications/applicationMeta';
import { JOB_PARTS, LEVEL_LABELS, dayOfJob, isInPart } from './digestMeta';
import { byNames, sortByNames } from './nameFilters';

export interface JobContext {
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
  source: ({ sources }: FoundJob) => sources,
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
