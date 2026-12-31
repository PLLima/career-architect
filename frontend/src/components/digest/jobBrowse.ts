import type { FoundJob, JobDecision } from '../../api/digestTypes';
import {
  type BrowseConfig,
  type BrowseOption,
  type FilterDef,
  choiceSort,
  compareText,
  optionsOf,
} from '../../utils/browse';
import { countOf } from '../../utils/countOf';
import { FIT_LABELS, fitLabel } from '../../utils/fitLabels';
import { employerNames } from '../../utils/jobNames';
import {
  CONTRACT_LABELS,
  HOURS_LABELS,
  JOB_PARTS,
  LEVEL_LABELS,
  WORKPLACE_LABELS,
  dayOfJob,
  isInPart,
} from './digestMeta';
import { daysSince, payOrder, payText, startText } from './jobTexts';
import { byNames, sortByNames } from './nameFilters';

export interface JobContext {
  /**
   * Jobs decided on since the list was filtered last, with what was decided before: they stay
   * where they are, so that it can be undone there.
   */
  justDecided: ReadonlyMap<string, JobDecision>;
}

type JobFilter = FilterDef<FoundJob, JobContext>;

/** The filter that tiles above the list show, instead of a menu. */
export const PART_FILTER = 'part';

const NAMES = {
  field: ({ fields }: FoundJob) => fields,
  country: ({ countries }: FoundJob) => countries,
  region: ({ where }: FoundJob) =>
    where.filter(({ region }) => region).map(({ country, region }) => `${country}: ${region}`),
  source: ({ sources }: FoundJob) => sources,
  company: ({ company_group }: FoundJob) => [company_group],
};
const named = (key: keyof typeof NAMES, label: string, many: string): JobFilter =>
  byNames<FoundJob, JobContext>(key, label, `All ${many}`, NAMES[key], `Search ${many}`);
const FIELD = named('field', 'Field', 'fields');
const COUNTRY = named('country', 'Country', 'countries');
const REGION = named('region', 'Region', 'regions');
const SOURCE = named('source', 'Found at', 'lists');
/** One entry for a company and everything that belongs to it, found by each of its names. */
const COMPANY: JobFilter = {
  ...named('company', 'Company', 'companies'),
  options: (jobs) => {
    const groups = new Map<string, { count: number; names: Set<string> }>();
    for (const job of jobs) {
      const group = groups.get(job.company_group) ?? { count: 0, names: new Set<string>() };
      group.count += 1;
      employerNames(job).forEach((name) => group.names.add(name));
      groups.set(job.company_group, group);
    }
    return [...groups]
      .filter(([name]) => name)
      .sort(([one], [other]) => compareText(one, other))
      .map(([name, { count, names }]) => ({
        value: name,
        label: name,
        detail: countOf(count, 'job'),
        keywords: [...names],
      }));
  },
};

/** A filter with a fixed list of answers, of which a job can have several. */
const chosen = <T extends string>(
  key: string,
  label: string,
  allLabel: string,
  labels: Readonly<Record<T, string>>,
  read: (job: FoundJob) => readonly (T | null)[],
): JobFilter => ({
  key,
  label,
  allLabel,
  options: () => optionsOf(labels),
  matches: (job, value) => read(job).includes(value as T),
});
const LEVEL = chosen('level', 'Kind of job', 'All kinds', LEVEL_LABELS, ({ level }) => [level]);
const WORKPLACE = chosen('works', 'Workplace', 'Any workplace', WORKPLACE_LABELS, ({ works }) => [
  works,
]);
const CONTRACT = chosen(
  'contract',
  'Contract',
  'Any contract',
  CONTRACT_LABELS,
  ({ contracts }) => contracts,
);
const HOURS = chosen('hours', 'Working hours', 'Any hours', HOURS_LABELS, ({ hours }) => hours);

const optionOf = (value: number, label: string): BrowseOption => ({ value: String(value), label });

const POSTED: JobFilter = {
  key: 'posted',
  label: 'Day posted',
  allLabel: 'Any day',
  options: () => [
    optionOf(1, 'Since yesterday'),
    ...[3, 7, 14, 30].map((days) => optionOf(days, `In the last ${countOf(days, 'day')}`)),
  ],
  matches: (job, value) => daysSince(dayOfJob(job)) <= Number(value),
};
/** A job that starts right away comes before every month. */
const startOrder = (starts: string): string => (starts === 'now' ? '0' : starts);
const START: JobFilter = {
  key: 'start',
  label: 'Start',
  allLabel: 'Any start',
  // By month, and not by its name.
  options: (jobs) =>
    [...new Set(jobs.map(({ starts }) => starts).filter(Boolean))]
      .sort((one, other) => startOrder(one).localeCompare(startOrder(other)))
      .map((value) => ({ value, label: startText(value) })),
  matches: ({ starts }, value) => starts === value,
};

const LENGTHS = [
  { least: 1, most: 3, label: 'Up to 3 months' },
  { least: 4, most: 6, label: '4 to 6 months' },
  { least: 7, most: 12, label: '7 to 12 months' },
  { least: 13, most: Infinity, label: 'More than 12 months' },
];
const LENGTH: JobFilter = {
  key: 'length',
  label: 'Length',
  allLabel: 'Any length',
  options: () => LENGTHS.map(({ least, label }) => optionOf(least, label)),
  matches: ({ lasts }, value) =>
    LENGTHS.some(
      ({ least, most }) =>
        least === Number(value) && lasts !== null && lasts.least <= most && lasts.most >= least,
    ),
};
const EXPERIENCE: JobFilter = {
  key: 'experience',
  label: 'Experience',
  allLabel: 'Any experience',
  options: () => [
    optionOf(0, 'None needed'),
    ...[1, 2, 3, 5, 10].map((years) => optionOf(years, `At most ${countOf(years, 'year')}`)),
  ],
  matches: ({ experience }, value) => experience !== null && experience <= Number(value),
};
const PAY: JobFilter = {
  key: 'pay',
  label: 'Pay',
  allLabel: 'With or without',
  options: () => [
    { value: 'stated', label: 'Stated' },
    { value: 'open', label: 'Not stated' },
  ],
  matches: ({ pay }, value) => (pay !== null) === (value === 'stated'),
};
const OPEN: JobFilter = {
  key: 'open',
  label: 'What you ask for',
  allLabel: 'Stated or not',
  options: () => [
    { value: 'no', label: 'All of it stated' },
    { value: 'yes', label: 'Something not stated' },
  ],
  matches: ({ open }, value) => open.length > 0 === (value === 'yes'),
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
    // What most people ask first; the rest is behind "More filters".
    POSTED,
    {
      key: 'fit',
      label: 'Fit',
      allLabel: 'All fits',
      options: () => optionsOf(FIT_LABELS),
      matches: ({ fit }, value) => fit.level === value,
    },
    COUNTRY,
    WORKPLACE,
    FIELD,
    LEVEL,
    REGION,
    CONTRACT,
    HOURS,
    PAY,
    START,
    LENGTH,
    EXPERIENCE,
    COMPANY,
    SOURCE,
    OPEN,
  ],
  sorts: [
    { key: 'posted', label: 'Day posted', value: dayOfJob, defaultDir: 'desc' },
    { key: 'fit', label: 'Fit', value: ({ fit }) => fit.score, defaultDir: 'desc' },
    {
      key: COMPANY.key,
      label: COMPANY.label,
      // The branches of a company follow each other. A tab comes before every sign of a name.
      value: ({ company_group, shown_company }) =>
        company_group ? `${company_group}\t${shown_company}` : null,
      defaultDir: 'asc',
    },
    {
      key: 'title',
      label: 'Job title',
      value: ({ shown_title }) => shown_title || null,
      defaultDir: 'asc',
    },
    sortByNames(COUNTRY, NAMES.country),
    sortByNames(REGION, NAMES.region),
    sortByNames(FIELD, NAMES.field),
    choiceSort(LEVEL),
    choiceSort(WORKPLACE),
    choiceSort(CONTRACT),
    choiceSort(HOURS),
    { key: 'pay', label: 'Pay', value: payOrder, defaultDir: 'desc' },
    {
      key: 'start',
      label: 'Start',
      value: ({ starts }) => startOrder(starts) || null,
      defaultDir: 'asc',
    },
    {
      key: 'length',
      label: 'Length',
      value: ({ lasts }) => lasts && lasts.most,
      defaultDir: 'asc',
    },
    {
      key: 'experience',
      label: 'Experience',
      value: ({ experience }) => experience,
      defaultDir: 'asc',
    },
    sortByNames(SOURCE, NAMES.source),
    {
      key: 'open',
      label: 'What you ask for',
      value: ({ open }) => open.length,
      defaultDir: 'asc',
    },
  ],
};

/** The text a search looks in. */
export const jobText = (job: FoundJob): string =>
  [
    job.shown_title,
    job.title,
    ...employerNames(job),
    ...job.places,
    ...job.countries,
    ...NAMES.region(job),
    ...job.fields,
    job.contract,
    ...job.contracts.map((one) => CONTRACT_LABELS[one]),
    ...job.hours.map((one) => HOURS_LABELS[one]),
    job.workplace,
    job.works ? WORKPLACE_LABELS[job.works] : '',
    payText(job),
    startText(job.starts),
    LEVEL_LABELS[job.level],
    fitLabel(job.fit),
    ...job.notes,
  ].join(' ');

/** The best fit first, which is the order of jobs that are alike in the chosen one. */
export const bestFirst = (jobs: readonly FoundJob[]): FoundJob[] =>
  [...jobs].sort(
    (one, other) =>
      other.fit.score - one.fit.score || dayOfJob(other).localeCompare(dayOfJob(one)),
  );
