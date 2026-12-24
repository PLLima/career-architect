import type { ArchivedDocument } from './profileTypes';

/** How far an application got. */
export type Stage = 'preparation' | 'documents' | 'assessment' | 'interview' | 'offer';
/** What happens there: `to_do` is one's own turn, `waiting` the employer's, the rest are ends. */
export type State =
  | 'to_do'
  | 'waiting'
  | 'rejected'
  | 'withdrawn'
  | 'no_answer'
  | 'accepted'
  | 'declined';

export type PostingSource =
  | 'company_site'
  | 'job_board'
  | 'event'
  | 'recruiter'
  | 'referral'
  | 'school'
  | 'other';
export type PostingStatus = 'open' | 'closed' | 'unknown';
export type Channel = 'online_form' | 'email' | 'in_person';
export type SentDocument = 'resume' | 'cover_letter';
export type AnswerOrigin = 'before_writing' | 'application_form' | 'message';

export interface PostingInput {
  company: string;
  title: string;
  country: string;
  description: string;
  source: PostingSource | null;
  event_name: string;
  external_id: string;
  status: PostingStatus;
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

export interface StatusInput extends StatusStep {
  channel?: Channel | null;
  sent_documents?: SentDocument[];
}

export interface AnsweredQuestion {
  question: string;
  answer: string;
  origin: AnswerOrigin;
}

/** What can be edited in an application, besides its status and its posting. */
export interface ApplicationDetails {
  resume_id: string | null;
  cover_letter_id: string | null;
  sent_documents: SentDocument[];
  channel: Channel | null;
  applied_at: string;
  company_research: string;
  answered_questions: AnsweredQuestion[];
  notes: string;
}

export interface Application extends ApplicationDetails {
  id: string;
  posting: Posting;
  status: StatusStep;
  history: StatusStep[];
  /** `null` with an ID: the document was deleted since. */
  resume: ArchivedDocument | null;
  cover_letter: ArchivedDocument | null;
  updated_at: string;
}
