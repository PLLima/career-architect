import type { Fit, FitPart, SortedPart } from './applicationTypes';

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

export type Workplace = 'on_site' | 'hybrid' | 'remote';
export type ContractKind = 'permanent' | 'fixed_term' | 'temporary' | 'freelance';
export type WorkingHours = 'full_time' | 'part_time';
export type PayPeriod = 'hour' | 'day' | 'week' | 'month' | 'year';

/** A whole country, or some regions of it, by their English names. */
export interface WantedPlace {
  country: string;
  regions: string[];
}

/** A number of months. */
export interface MonthSpan {
  least: number;
  most: number;
}

/** What a person looks for. Everything that is empty or `null` does not matter. */
export interface DigestSettings {
  /** `null` follows the Career Database. */
  fields: string[] | null;
  levels: WantedLevel[] | null;
  /** None is everywhere. */
  places: WantedPlace[];
  workplaces: Workplace[];
  /** How many days ago a job was posted at most. */
  posted_within: number | null;
  /** Words of a title that always fit, and that never do. */
  also: string[];
  never: string[];
  /** Names of companies whose jobs are not shown. */
  not_at: string[];
  contracts: ContractKind[];
  hours: WorkingHours[];
  /** What a job pays at least. */
  pay: { amount: number; currency: string; per: PayPeriod } | null;
  /** Months such as `2027-03`, or "" for no limit. */
  starts: { first: string; last: string } | null;
  lasts: MonthSpan | null;
  /** The most years of experience that a job asks for. */
  experience: number | null;
  only_my_languages: boolean;
  needs_permit: boolean;
}

export interface DigestField {
  key: string;
  name: string;
  /** The group of fields that it is in, or "" for one of the person's own. */
  chapter: string;
  from: 'focus_area' | 'extra';
}

export type SourceStatus = 'never' | 'read' | 'partly' | 'refused' | 'failed' | 'gone';

/** A detail that does not fit. The job is kept, and shown as soon as that wish changes. */
export type HiddenReason =
  | 'region'
  | 'workplace'
  | 'age'
  | 'contract'
  | 'hours'
  | 'pay'
  | 'start'
  | 'duration'
  | 'experience'
  | 'language'
  | 'permit';
/** Why a job is not on the list: it is something else, or a detail of it does not fit. */
export type LeftOutReason = 'level' | 'field' | 'word' | 'country' | 'company' | HiddenReason;
/** What a job does not say, although the person asked for it. */
export type OpenPoint =
  | Exclude<HiddenReason, 'language' | 'permit'>
  | 'country'
  | 'currency'
  | 'remote_from';

/** A job of a wanted level that is not shown, and why. */
export interface LeftOutJob {
  title: string;
  url: string;
  why: LeftOutReason;
}

/** A kind of employers, such as hospitals, or a kind of sites. */
export interface Sector {
  key: string;
  name: string;
}

/** The sector of the lists that a person added. */
export const OWN_SECTOR = 'own';

/** A list of open jobs that the app reads. */
export interface DigestSource {
  key: string;
  name: string;
  /** What a person opens to see the same list. */
  url: string;
  /** The key of a sector. */
  sector: string;
  /** English names of where it had jobs, at most 12, the most first. */
  countries: string[];
  /** It has jobs in more countries than that. */
  is_everywhere: boolean;
  /** Names of the fields in which it had jobs, the most first. */
  fields: string[];
  is_on: boolean;
  /** It fits the countries and the fields that the person looks for. */
  is_wanted: boolean;
  read_at: string | null;
  status: SourceStatus;
  /** Only its newest jobs are read, on purpose. */
  is_newest: boolean;
  /** Why it could not be read, or only partly, in a sentence. */
  message: string;
  total: number;
  read: number;
  fitting: number;
  /** Some of the jobs that were left out. */
  left_out: LeftOutJob[];
  /** How the site asks to be named next to its jobs, or "". */
  credit: string;
}

/** Every list of jobs, a few thousand. */
export interface DigestSources {
  /** In the order in which they are shown. */
  sectors: Sector[];
  sources: DigestSource[];
}

/** What the app finds when it reads a list once, without storing anything. */
export interface ListCheck {
  url: string;
  /** A name that the app suggests. */
  name: string;
  total: number;
  read: number;
  is_whole: boolean;
  is_newest: boolean;
  /** Whether the list has the texts of its jobs, or each job is opened on its own. */
  has_texts: boolean;
  fitting: number;
  /** Up to five of them. */
  titles: string[];
  /** What the person should know, or "". */
  message: string;
}

/** Whether the app looks by itself, and how much it reads then. */
export interface DigestRoutine {
  /** Whether the first opening of a day looks for new jobs. */
  starts_by_itself: boolean;
  /** Every list that is switched on, also those that had no job of the wanted kind before. */
  reads_all: boolean;
}

/** Why the app does not read a site itself. */
export type WhyClosed = 'closed' | 'browser_only' | 'account' | 'unread';

/** An address that opens a search with what the person looks for. */
export interface PreparedSearch {
  label: string;
  /** The name of a field, or "". */
  field: string;
  /** An English name, or "" for everywhere. */
  country: string;
  url: string;
}

/** A site that a person opens, because the app does not read it. */
export interface SearchSite {
  key: string;
  name: string;
  kind: 'job_site' | 'employer';
  /** Keys of sectors. */
  sectors: string[];
  /** Names; none is every field. */
  fields: string[];
  /** English names; none is the whole world. */
  countries: string[];
  /** It fits what the person looks for. */
  is_wanted: boolean;
  /** One for each field and country that the person looks for, at most 40. */
  searches: PreparedSearch[];
  /** Its start page, for a site whose searches have no address of their own. */
  url: string;
  why: WhyClosed;
  /** Whether somebody could try the addresses. */
  is_tried: boolean;
  note: string;
}

/** The sites with searches to open yourself, some hundreds. */
export interface DigestSearches {
  sectors: Sector[];
  sites: SearchSite[];
}

export type JobDecision = 'none' | 'saved' | 'dismissed';

export interface FoundJob {
  id: string;
  /** As the list says them. */
  title: string;
  company: string;
  /** The title without what is said elsewhere, such as the place and the kind of job. */
  shown_title?: string;
  /** The tidy name of the company, or "" when the list has something else in its place. */
  shown_company?: string;
  /** The company that branches, regions and other spellings of the name belong to. */
  company_group?: string;
  places: string[];
  countries: string[];
  /** Those countries with their regions, as far as they are known. */
  where: { country: string; region: string }[];
  /** As the site of the employer writes them. */
  workplace: string;
  contract: string;
  /** What the list and the text say, or nothing. */
  works: Workplace | null;
  contracts: ContractKind[];
  hours: WorkingHours[];
  pay: { least: number; most: number; currency: string; per: PayPeriod } | null;
  /** A month such as `2027-03`, or `now`. */
  starts: string;
  lasts: MonthSpan | null;
  /** The years of experience that it asks for at least. */
  experience: number | null;
  open: OpenPoint[];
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
  fit: Fit;
  /** What can rule somebody out, in sentences. */
  notes: string[];
}

/** What an application needs and the list of a job does not say. */
export interface MissingJobDetails {
  company?: string;
  /** An English name. */
  country?: string;
}

export interface FoundJobDetails extends FoundJob {
  text: string;
  /** The text in the parts of the standard form; empty when it does not show them. */
  form: SortedPart[];
  fit_parts: FitPart[];
  /** How the sites that it was found at ask to be named. */
  credits: string[];
}

export interface DigestLook extends DigestRoutine {
  state: 'never' | 'running' | 'unfinished' | 'finished';
  last_at: string | null;
  /** This is the first opening of a day, and a look may begin by itself. */
  is_due: boolean;
  /** No field of work is known yet, so a look could find nothing. */
  needs_wish: boolean;
  /** How many lists the next look reads, and how many are switched on. */
  lists: number;
  lists_on: number;
  /** How many of those could not be read, or only in part. */
  problems: number;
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
  /** Open and closed ones. */
  jobs: FoundJob[];
  /** How many of the found jobs a detail hides, the most first. */
  hidden: { why: HiddenReason; count: number }[];
  /** Jobs that were found, but not kept because there are too many. */
  not_kept: number;
  look: DigestLook;
}

export interface DigestProgress {
  /** First the lists are read, and then the texts of the jobs that can fit. */
  phase: 'lists' | 'texts';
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
  /** The key of the site it was copied from, or "" for another one. */
  source: string;
}

export interface CopiedPageResult {
  digest: Digest;
  read: number;
  added: number;
  known: number;
  left_out: number;
}
