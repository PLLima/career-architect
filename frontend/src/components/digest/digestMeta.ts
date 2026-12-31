import type {
  ContractKind,
  Digest,
  FoundJob,
  JobLevel,
  PayPeriod,
  WantedLevel,
  WantedPlace,
  WorkingHours,
  Workplace,
} from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { listOf } from '../../utils/listOf';
import { localIsoDate } from '../../utils/localTime';
import type { Tone } from '../ui/tones';

/** What a person can look for. */
export const WANTED_LEVEL_LABELS: Record<WantedLevel, string> = {
  internship: 'Internships',
  apprenticeship: 'Apprenticeships',
  student_job: 'Jobs for students',
  graduate: 'Jobs for graduates',
  regular: 'Regular jobs',
  senior: 'Senior jobs',
  lead: 'Management jobs',
  doctoral: 'Doctorates and postdocs',
  volunteering: 'Volunteering',
};
export const WANTED_LEVELS = Object.keys(WANTED_LEVEL_LABELS) as WantedLevel[];

export const LEVEL_LABELS: Record<JobLevel, string> = {
  internship: 'Internship',
  apprenticeship: 'Apprenticeship',
  student_job: 'Student job',
  graduate: 'For graduates',
  unclear: 'For students or beginners',
  regular: 'Regular job',
  senior: 'Senior',
  lead: 'Management',
  doctoral: 'Doctorate or postdoc',
  volunteering: 'Volunteering',
};

export const WORKPLACE_LABELS: Record<Workplace, string> = {
  on_site: 'On site',
  hybrid: 'Hybrid',
  remote: 'Remote',
};
export const CONTRACT_LABELS: Record<ContractKind, string> = {
  permanent: 'Permanent',
  fixed_term: 'Fixed-term',
  temporary: 'Temporary agency',
  freelance: 'Freelance',
};
export const HOURS_LABELS: Record<WorkingHours, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
};
export const PAY_PERIOD_LABELS: Record<PayPeriod, string> = {
  hour: 'an hour',
  day: 'a day',
  week: 'a week',
  month: 'a month',
  year: 'a year',
};

/** The answers of a list, in the order of their labels. */
export const optionsOf = <T extends string>(
  labels: Readonly<Record<T, string>>,
): { value: T; label: string }[] =>
  (Object.entries(labels) as [T, string][]).map(([value, label]) => ({ value, label }));

/** The day an employer posted a job, or the day the app found it. */
export const dayOfJob = ({ posted_at: posted, first_seen_at: seen }: FoundJob): string =>
  posted || localIsoDate(seen);

/** The parts of the list of jobs, each a tile above it. "" are the open ones. */
export type JobPart = '' | 'new' | 'saved' | 'applications' | 'dismissed' | 'closed';
export const JOB_PARTS: Record<JobPart, string> = {
  '': 'Open jobs',
  new: 'New',
  saved: 'Saved',
  applications: 'In Applications',
  dismissed: 'Not for me',
  closed: 'Closed',
};

/** The color of each part, on its tile and on its jobs. */
export const PART_TONES: Record<JobPart, Tone | undefined> = {
  '': undefined,
  new: 'accent',
  // It waits for the person, and then for somebody else.
  saved: 'yours',
  applications: 'theirs',
  dismissed: 'neutral',
  closed: 'neutral',
};

/** Whether a job belongs to a part of the list. */
export function isInPart(job: FoundJob, part: string): boolean {
  const isDismissed = job.decision === 'dismissed';
  switch (part as JobPart) {
    case 'new':
      return job.is_new && !job.is_closed && !isDismissed;
    case 'saved':
      return job.decision === 'saved';
    case 'applications':
      return job.application_id !== null;
    case 'dismissed':
      return isDismissed;
    case 'closed':
      return job.is_closed && !isDismissed;
    default:
      return !job.is_closed && !isDismissed;
  }
}

/** How many jobs are new, as the tile above the list says it. */
export const newJobsIn = ({ jobs }: Pick<Digest, 'jobs'>): number =>
  jobs.filter((job) => isInPart(job, 'new')).length;

/** Up to four names, or three and how many more there are. */
export const someOf = (names: readonly string[]): string =>
  names.length > 4 ? listOf([...names.slice(0, 3), `${names.length - 3} more`]) : listOf(names);

/** "France", "Canada (Quebec and Ontario)" or "Germany (5 regions)". */
const describePlace = ({ country, regions }: WantedPlace): string =>
  regions.length === 0
    ? country
    : `${country} (${regions.length > 2 ? countOf(regions.length, 'region') : listOf(regions)})`;

/** What a person looks for, in a sentence. */
export function describeWanted({ settings, defaults, fields }: Digest): string {
  const levels = settings.levels ?? defaults.levels;
  const kinds =
    levels.length === WANTED_LEVELS.length
      ? 'jobs of every kind'
      : listOf(levels.map((level) => WANTED_LEVEL_LABELS[level].toLowerCase()));
  const names = (settings.fields ?? defaults.fields).map(
    (key) => fields.find((field) => field.key === key)?.name ?? key,
  );
  const places =
    settings.places.length > 0 ? `in ${someOf(settings.places.map(describePlace))}` : 'anywhere';
  // Without a field, only the words that always fit are left.
  const what = names.length > 0 ? `in ${someOf(names)}` : 'whose title has one of your words';
  return `You look for ${kinds} ${what}, ${places}.`;
}
