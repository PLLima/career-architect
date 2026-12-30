import type { MatchLevel } from './applicationTypes';

/** For whom a job is. `unclear`: for students or beginners, but nobody says which of them. */
export type JobLevel =
  | 'internship'
  | 'apprenticeship'
  | 'student_job'
  | 'graduate'
  | 'regular'
  | 'senior'
  | 'lead'
  | 'doctoral'
  | 'volunteering'
  | 'unclear';
/** What a person can look for. A job whose level is not clear is always shown. */
export type WantedLevel = Exclude<JobLevel, 'unclear'>;

export interface DigestSettings {
  /** Whether the first opening of a day looks for new jobs. */
  starts_by_itself: boolean;
  /** `null` follows the Career Database. */
  fields: string[] | null;
  levels: WantedLevel[] | null;
  /** English names; none is everywhere. */
  countries: string[];
  /** Words of a title that always fit, and that never do. */
  also: string[];
  never: string[];
}

export interface DigestField {
  key: string;
  name: string;
  from: 'focus_area' | 'extra';
}

export type SourceGroup = 'quant' | 'technology' | 'industry' | 'job_sites' | 'own';
export type SourceStatus = 'never' | 'read' | 'partly' | 'refused' | 'failed' | 'gone';
export type LeftOutReason = 'field' | 'word' | 'country';

/** A job of a wanted level that is not shown, and why. */
export interface LeftOutJob {
  title: string;
  url: string;
  why: LeftOutReason;
}

/** A list of open jobs that the app reads. */
export interface DigestSource {
  key: string;
  name: string;
  /** What a person opens to see the same list. */
  url: string;
  group: SourceGroup;
  is_on: boolean;
  read_at: string | null;
  status: SourceStatus;
  /** Why it could not be read, or only partly, in a sentence. */
  message: string;
  total: number;
  read: number;
  fitting: number;
  left_out: LeftOutJob[];
}

/** A search that a person opens at a site which lets no program read its list. */
export interface PreparedSearch {
  site: string;
  /** The name of a field. */
  field: string;
  /** An English name, or "" for everywhere. */
  country: string;
  url: string;
}

export type JobDecision = 'none' | 'saved' | 'dismissed';

export interface FoundJob {
  id: string;
  title: string;
  company: string;
  places: string[];
  countries: string[];
  workplace: string;
  contract: string;
  level: JobLevel;
  /** Names of fields. */
  fields: string[];
  url: string;
  posted_at: string | null;
  first_seen_at: string;
  is_new: boolean;
  is_closed: boolean;
  decision: JobDecision;
  application_id: string | null;
  /** The names of the lists and pages that it was found in. */
  sources: string[];
  has_text: boolean;
  fit: { score: number; level: MatchLevel };
  /** What can rule somebody out, in sentences. */
  notes: string[];
}

/** What an application needs and the list of a job does not say. */
export interface MissingJobDetails {
  company?: string;
  /** An English name. */
  country?: string;
}

/** One part of the number. */
export interface FitPart {
  name: 'field' | 'skills';
  /** `null` when it does not count. */
  percent: number | null;
  /** How much of the number it makes, in percent. */
  share: number;
  met: string[];
  missing: string[];
  reason: string;
}

export interface FoundJobDetails extends FoundJob {
  text: string;
  fit_parts: FitPart[];
}

export interface DigestLook {
  state: 'never' | 'running' | 'unfinished' | 'finished';
  last_at: string | null;
  /** This is the first opening of a day. */
  is_due: boolean;
  left_today: number;
  read_jobs: number;
  /** Pages of jobs that wait for the next look. */
  waiting_pages: number;
}

export interface Digest {
  settings: DigestSettings;
  /** What `null` in the settings means now. */
  defaults: { fields: string[]; levels: WantedLevel[] };
  /** Every field that can be chosen. */
  fields: DigestField[];
  sources: DigestSource[];
  searches: PreparedSearch[];
  /** Open and closed ones. */
  jobs: FoundJob[];
  look: DigestLook;
}

export interface DigestProgress {
  done: number;
  total: number;
  source: string;
  read_jobs: number;
  new_jobs: number;
}

export type LookEvent =
  | { event: 'progress'; data: DigestProgress }
  | { event: 'done'; data: { digest: Digest } }
  | { event: 'error'; data: { message: string } };

export interface CopiedPage {
  html: string;
  text: string;
  /** The site it was copied from, or "" for another one. */
  source: string;
}

export interface CopiedPageResult {
  digest: Digest;
  read: number;
  added: number;
  known: number;
  left_out: number;
}
