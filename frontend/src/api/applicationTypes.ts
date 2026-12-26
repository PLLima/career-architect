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

/** What is true of a position for everybody. */
export interface PostingInput {
  company: string;
  title: string;
  country: string;
  description: string;
  external_id: string;
  status: PostingStatus;
  /** What the posting says, in English and always in the same parts. */
  brief: PostingBrief;
}

export interface Posting extends PostingInput {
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
  created_at: string;
  updated_at: string;
}

/** What an application gets in English. */
export interface EnglishInput {
  brief: PostingBrief;
  texts: { original: string; text: string }[];
}

export interface EnglishDraft extends EnglishInput {
  /** What was not used because it changed a fact, in words for the user. */
  left_out: string[];
  model_used: string;
}

export interface EnglishRequest {
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
}
