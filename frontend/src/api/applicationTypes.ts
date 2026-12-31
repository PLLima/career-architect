import type { ArchivedDocument } from './profileTypes';
import type { GeminiTier, LLMProvider } from './types';

/**
 * How far an application got. `checks` are references, a medical exam, a visa and the like,
 * before or after an offer.
 */
export type Stage =
  | 'preparation'
  | 'documents'
  | 'assessment'
  | 'interview'
  | 'checks'
  | 'offer';
/**
 * What happens there: `to_do` is one's own turn, `waiting` and `waitlisted` (on a waiting or
 * reserve list) are the employer's, the rest are ends.
 */
export type State =
  | 'to_do'
  | 'waiting'
  | 'waitlisted'
  | 'rejected'
  | 'withdrawn'
  | 'canceled'
  | 'no_answer'
  | 'accepted'
  | 'declined';

export type PostingSource =
  | 'company_site'
  | 'job_board'
  | 'job_digest'
  | 'social_network'
  | 'search'
  | 'event'
  | 'recruiter'
  | 'referral'
  | 'school'
  | 'other';
/** `none`: a handout, or a letter on one's own initiative, answers no posting. */
export type PostingStatus = 'open' | 'closed' | 'none' | 'unknown';
export type Channel =
  | 'online_form'
  | 'email'
  | 'in_person'
  | 'through_someone'
  | 'mail'
  | 'other';
export type SentDocument = 'resume' | 'cover_letter';
export type AnswerOrigin = 'before_writing' | 'application_form' | 'message' | 'interview';

/** The parts of a posting in its standard form, in the order they are shown. */
export type BriefPart =
  | 'summary'
  | 'responsibilities'
  | 'requirements'
  | 'preferred'
  | 'tools'
  | 'conditions'
  | 'process'
  | 'team'
  | 'other';
export type PostingBrief = Record<BriefPart, string[]>;

/** A line of a posting in its own words. A heading stands above the lines after it. */
export interface SortedLine {
  text: string;
  is_heading: boolean;
}

/** One part of the standard form, sorted without a model. */
export interface SortedPart {
  part: BriefPart;
  lines: SortedLine[];
}

/** What is true of a position for everybody. */
export interface PostingInput {
  company: string;
  title: string;
  country: string;
  description: string;
  external_id: string;
  status: PostingStatus;
  /** What the posting says, in English and always in the same parts; `null` leaves it as it is. */
  brief: PostingBrief | null;
}

export interface Posting extends PostingInput {
  brief: PostingBrief;
  /** Its text sorted without a model, as long as `brief` is empty; empty when it shows no parts. */
  form: SortedPart[];
  /** Its text was changed after `brief` was written from it. */
  is_brief_outdated: boolean;
  /** The text as it is now and the form as it is, as the service names them; "" when it fits. */
  text_basis: string;
  form_hash: string;
  fetched_at: string;
}

export interface StatusStep {
  stage: Stage;
  state: State;
  /** The day it happened, or "" when it is not known. */
  date: string;
  note: string;
}

/** A position somebody adds by hand, before there is a document for it. */
export interface NewApplication extends FoundThrough {
  posting: PostingInput;
  /** Where it stands when it is added. */
  step: StatusStep;
}

export interface StatusInput extends StatusStep {
  channel?: Channel | null;
  sent_documents?: SentDocument[];
}

export interface AnsweredQuestion {
  question: string;
  answer: string;
  origin: AnswerOrigin;
  /** As they were before the app put them in English, or "". */
  original_question: string;
  original_answer: string;
}

/** How somebody heard of a position. */
export interface FoundThrough {
  source: PostingSource | null;
  /** Only when the source is an event. */
  event_name: string;
  /** What it was, only when the source is "Something else". */
  source_detail: string;
}

/** What can be edited in an application, besides its posting. */
export interface ApplicationDetails extends FoundThrough {
  resume_id: string | null;
  cover_letter_id: string | null;
  sent_documents: SentDocument[];
  channel: Channel | null;
  /** The oldest step first; the last one is where it stands. */
  history: StatusStep[];
  company_research: string;
  answered_questions: AnsweredQuestion[];
  notes: string;
}

export type MatchLineKind = 'required' | 'preferred' | 'tool' | 'duty' | 'team' | 'condition';
export type MatchVerdict =
  | 'met'
  | 'partly'
  | 'missing'
  | 'only_you'
  | 'not_about_the_work'
  | 'not_compared';
export type MatchPartName = 'asked' | 'work';
export type MatchLevel = 'strong' | 'good' | 'partial' | 'weak';

/** What proves a line: an entry with its title at that time, an answer or the place. */
export interface MatchProof {
  section: string;
  /** Empty for what is no entry of the Career Database. */
  id: string;
  title: string;
}

/** One thing a posting says, how it compares and why. */
export interface MatchLine {
  text: string;
  kind: MatchLineKind;
  verdict: MatchVerdict;
  proof: MatchProof[];
  note: string;
}

/** One part of the number and the lines it is made of. */
export interface MatchPart {
  name: MatchPartName;
  points: number;
  max_points: number;
  /** `null` when it does not count. */
  percent: number | null;
  /** How much of the number it makes, in percent. */
  share: number;
  /** Why it does not count, or "". */
  reason: '' | 'too_few' | 'no_focus_areas' | 'nothing_said' | 'nothing_counts';
  lines: MatchLine[];
}

/** How much of what a posting asks for the Career Database proves. */
export interface Match {
  /** `null` when too few lines count for a number. */
  score: number | null;
  level: MatchLevel | null;
  parts: MatchPart[];
  /** They do not change the number. */
  conditions: MatchLine[];
  checked_at: string;
  /** Whether what was compared changed since, or the way it is compared: then nothing is shown. */
  outdated: '' | 'changed' | 'method';
}

/** One part of a fit, which is worked out without AI. */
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

/** How well a job fits by the rules of the Job Digest, without AI. */
export interface Fit {
  score: number;
  level: MatchLevel;
}

export interface FirstFit extends Fit {
  parts: FitPart[];
  /** What a number cannot weigh, in sentences. */
  notes: string[];
}

export interface Application extends ApplicationDetails {
  id: string;
  posting: Posting;
  /** The last step of the history. */
  status: StatusStep;
  /** The order of the stages that somebody expects, or none for the usual one. */
  stage_order: Stage[];
  /** The day the documents were sent, or "". */
  applied_at: string;
  /** `null` with an ID: the document was deleted since. */
  resume: ArchivedDocument | null;
  cover_letter: ArchivedDocument | null;
  /** As they were before the app put them in English, or "". */
  company_research_original: string;
  notes_original: string;
  /** Whether something is not in English yet, or the posting not in its standard form. */
  needs_english: boolean;
  /** `null` when it was not checked yet, or when there was no posting. */
  match: Match | null;
  /** What the app works out without AI, as long as there is no match to show. */
  first_fit: FirstFit | null;
  created_at: string;
  updated_at: string;
}

/** What an application gets in English. */
export interface EnglishInput {
  brief: PostingBrief;
  /** Which text `brief` was written from, as the service names it, or "" without one. */
  brief_basis: string;
  /** The standard form that `brief` takes the place of, named in the same way, or "" for none. */
  replaces: string;
  texts: { original: string; text: string }[];
}

export interface EnglishDraft extends EnglishInput {
  /** What was not used because it changed a fact, in words for the user. */
  left_out: string[];
  model_used: string;
}

/** Which model works on an application. */
export interface ApplicationModelRequest {
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
}

export interface EnglishRequest extends ApplicationModelRequest {
  /** Only the standard form of the posting, once more. */
  renews_form?: boolean;
}
