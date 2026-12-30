import type {
  AnswerOrigin,
  Application,
  BriefPart,
  Channel,
  FoundThrough,
  PostingBrief,
  PostingSource,
  PostingStatus,
  SentDocument,
} from '../../api/applicationTypes';
import type { SelectOption } from '../ui/SelectMenu';

export const SOURCE_LABELS: Record<PostingSource, string> = {
  company_site: "The company's website",
  job_board: 'A job board',
  job_digest: 'Job Digest',
  social_network: 'A post on a social network',
  search: 'A search engine or an AI assistant',
  event: 'An event',
  recruiter: 'A recruiter',
  referral: 'Someone I know',
  school: 'My school',
  other: 'Something else',
};

/** How a position was found, in the person's own words if none of the others fits, or "". */
export const foundThrough = ({ source, source_detail: detail }: FoundThrough): string =>
  (source === 'other' && detail) || (source ? SOURCE_LABELS[source] : '');

/** The options of a list from its labels, in their order. */
export const optionsOf = <T extends string>(labels: Record<T, string>): SelectOption<T>[] =>
  (Object.entries(labels) as [T, string][]).map(([value, label]) => ({ value, label }));

export const POSTING_STATUS_LABELS: Record<PostingStatus, string> = {
  open: 'Still open',
  closed: 'Closed or taken down',
  none: 'There was no posting',
  unknown: 'Unknown',
};

export const ORIGIN_LABELS: Record<AnswerOrigin, string> = {
  before_writing: 'Before the documents were written',
  application_form: 'In the application form',
  message: 'In an email or a message',
  interview: 'In an interview or a call',
};

/** Most characters of the name of a company, a job or an event. */
export const MAX_NAME_CHARS = 200;
/** Most characters of the text of a job posting. */
export const MAX_DESCRIPTION_CHARS = 200_000;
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
  through_someone: 'Through a recruiter or someone I know',
  mail: 'By postal mail',
  other: 'In another way',
};

export type WrittenDocuments = Pick<Application, 'resume_id' | 'cover_letter_id'>;

/** The documents an application has. */
export const documentsOf = ({ resume_id, cover_letter_id }: WrittenDocuments): SentDocument[] => [
  ...(resume_id ? (['resume'] as const) : []),
  ...(cover_letter_id ? (['cover_letter'] as const) : []),
];

/** The parts of a job posting in its standard form, in the order they are shown. */
export const BRIEF_LABELS: Record<BriefPart, string> = {
  summary: 'In short',
  responsibilities: 'What you would do',
  requirements: 'What they ask for',
  preferred: 'Nice to have',
  tools: 'Tools and technologies',
  conditions: 'Contract and conditions',
  process: 'How to apply and what follows',
  team: 'The company and the team',
  other: 'Other details',
};
export const BRIEF_PARTS = Object.keys(BRIEF_LABELS) as BriefPart[];

/** A posting without its standard form. */
export const NO_BRIEF: PostingBrief = {
  summary: [],
  responsibilities: [],
  requirements: [],
  preferred: [],
  tools: [],
  conditions: [],
  process: [],
  team: [],
  other: [],
};

export const hasBrief = (brief: PostingBrief): boolean =>
  BRIEF_PARTS.some((part) => brief[part].length > 0);
