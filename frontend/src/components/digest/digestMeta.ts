import type { Digest, FoundJob, JobLevel, WantedLevel, WantedPlace } from '../../api/digestTypes';
import { countOf } from '../../utils/countOf';
import { listOf } from '../../utils/listOf';
import { localIsoDate } from '../../utils/localTime';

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
