import type {
  AnswerOrigin,
  Application,
  Channel,
  PostingSource,
  PostingStatus,
  SentDocument,
} from '../../api/applicationTypes';
import type { SelectOption } from '../ui/SelectMenu';

/** The form of an application that was not saved yet. */
export const APPLICATION_DRAFT_KEY = 'career-architect:unsaved-application:v1';

export const SOURCE_LABELS: Record<PostingSource, string> = {
  company_site: "The company's website",
  job_board: 'A job board',
  event: 'An event',
  recruiter: 'A recruiter',
  referral: 'Someone I know',
  school: 'My school',
  other: 'Something else',
};

/** The options of a list from its labels, in their order. */
export const optionsOf = <T extends string>(labels: Record<T, string>): SelectOption<T>[] =>
  (Object.entries(labels) as [T, string][]).map(([value, label]) => ({ value, label }));

export const POSTING_STATUS_LABELS: Record<PostingStatus, string> = {
  open: 'Still open',
  closed: 'Closed or taken down',
  unknown: 'Not known',
};

export const ORIGIN_LABELS: Record<AnswerOrigin, string> = {
  before_writing: 'Before the documents were written',
  application_form: 'In the application form',
  message: 'In an email or a message',
};

/** Most characters of a note, an answer or the research about a company. */
export const MAX_TEXT_CHARS = 5_000;

export const DOCUMENT_NAMES: Record<SentDocument, string> = {
  resume: 'Resume',
  cover_letter: 'Cover Letter',
};
export const CHANNEL_LABELS: Record<Channel, string> = {
  online_form: 'With an online form',
  email: 'By email or message',
  in_person: 'In person',
};

export type WrittenDocuments = Pick<Application, 'resume_id' | 'cover_letter_id'>;

/** The documents an application has. */
export const documentsOf = ({ resume_id, cover_letter_id }: WrittenDocuments): SentDocument[] => [
  ...(resume_id ? (['resume'] as const) : []),
  ...(cover_letter_id ? (['cover_letter'] as const) : []),
];
