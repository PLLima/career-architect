import { CircleHelp, type LucideIcon } from 'lucide-react';
import type { MatchLevel } from '../../api/applicationTypes';
import type {
  Digest,
  DigestSource,
  FitPart,
  FoundJob,
  JobLevel,
  LeftOutReason,
  SourceGroup,
  SourceStatus,
  WantedLevel,
} from '../../api/digestTypes';
import { listOf } from '../../utils/listOf';
import { localIsoDate, longDay } from '../../utils/localTime';
import { countOfJobs } from '../../utils/pastedLinks';
import { VERDICT_LOOKS } from '../ui/verdictLooks';

export const FIT_LABELS: Record<MatchLevel, string> = {
  strong: 'Strong fit',
  good: 'Good fit',
  partial: 'Partial fit',
  weak: 'Weak fit',
};

/** How well a job fits in a few words, such as "Good fit · 72%". */
export const fitLabel = ({ score, level }: FoundJob['fit']): string =>
  `${FIT_LABELS[level]} · ${score}%`;

export const FIT_PART_LABELS: Record<FitPart['name'], string> = {
  field: 'Field of work',
  skills: 'Tools and skills',
};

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

export const GROUP_LABELS: Record<SourceGroup, string> = {
  own: 'Added by you',
  job_sites: 'Job sites',
  quant: 'Trading and investment',
  technology: 'Technology',
  industry: 'Aerospace and defense',
};
export const SOURCE_GROUPS = Object.keys(GROUP_LABELS) as SourceGroup[];

/** Said where the service gives no sentence of its own. */
const STATUS_TEXTS: Record<SourceStatus, string> = {
  read: 'Read.',
  partly: 'Only a part of this list could be read.',
  refused: 'This site did not let the app read its list.',
  failed: 'This list could not be read.',
  gone: 'This list is no longer there.',
  never: 'Not read yet.',
};

export const STATUS_LOOKS: Record<SourceStatus, { icon: LucideIcon; tone: string }> = {
  read: VERDICT_LOOKS.met,
  partly: VERDICT_LOOKS.partly,
  refused: VERDICT_LOOKS.missing,
  failed: VERDICT_LOOKS.missing,
  gone: VERDICT_LOOKS.missing,
  never: { icon: CircleHelp, tone: 'text-text-muted' },
};

export const WHY_LEFT_OUT: Record<LeftOutReason, string> = {
  field: 'Another field of work',
  word: 'One of your words that never fit',
  country: 'Another country',
};

/** What the last look found in a list, or why it found nothing. */
export function describeSource(source: DigestSource): string {
  const { status, message, read_at: readAt, read, total, fitting } = source;
  const why = message || STATUS_TEXTS[status];
  if (!readAt || !['read', 'partly'].includes(status)) {
    return why;
  }
  const count =
    total > read ? `${read.toLocaleString('en-US')} of ${countOfJobs(total)}` : countOfJobs(read);
  const fits = fitting === 1 ? '1 fits' : `${fitting || 'none'} fit`;
  const found = `Read on ${longDay(readAt)}: ${count}, ${fits}.`;
  return status === 'read' && !message ? found : `${why} ${found}`;
}

/** Whether a list that is in use could not be read, or not to its end. */
export const hasProblem = ({ is_on: isOn, status }: DigestSource): boolean =>
  isOn && !['read', 'never'].includes(status);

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

/** Up to three names, and how many more there are. */
const someOf = (names: readonly string[]): string =>
  names.length > 4 ? listOf([...names.slice(0, 3), `${names.length - 3} more`]) : listOf(names);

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
  const countries = settings.places.map(({ country }) => country);
  const places = countries.length > 0 ? `in ${someOf(countries)}` : 'anywhere';
  // Without a field, only the words that always fit are left.
  const what = names.length > 0 ? `in ${someOf(names)}` : 'whose title has one of your words';
  return `You look for ${kinds} ${what}, ${places}.`;
}
