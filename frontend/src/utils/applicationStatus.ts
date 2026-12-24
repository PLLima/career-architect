/**
 * Where an application can stand, and the steps that lead there. The service allows the same
 * (`src/utils/application_status.py`); `tests/application_examples.json` keeps both alike.
 */
import type { Stage, State, StatusStep } from '../api/applicationTypes';
import type { Checked } from './contactChecks';
import { localIsoTime } from './localTime';

type Status = Pick<StatusStep, 'stage' | 'state'>;
export type StatusKey = `${Stage}/${State}`;

/** Every status with its name, in the order an application goes through them. */
const STATUS_LABELS: Partial<Record<StatusKey, string>> = {
  'preparation/to_do': 'Not applied yet',
  'preparation/withdrawn': 'Not used',
  'documents/waiting': 'Sent, awaiting an answer',
  'documents/rejected': 'Rejected on the documents',
  'documents/withdrawn': 'Withdrawn after applying',
  'documents/no_answer': 'No answer to the documents',
  'assessment/to_do': 'Test to take',
  'assessment/waiting': 'Awaiting the test result',
  'assessment/rejected': 'Rejected after the test',
  'assessment/withdrawn': 'Withdrawn at the test',
  'assessment/no_answer': 'No answer after the test',
  'interview/to_do': 'Interview to do',
  'interview/waiting': 'Awaiting the interview result',
  'interview/rejected': 'Rejected after the interview',
  'interview/withdrawn': 'Withdrawn at the interview',
  'interview/no_answer': 'No answer after the interview',
  'offer/to_do': 'Offer to answer',
  'offer/accepted': 'Offer accepted',
  'offer/declined': 'Offer declined',
  'offer/rejected': 'Offer taken back',
};

export const STATUS_KEYS = Object.keys(STATUS_LABELS) as StatusKey[];

export const STAGE_LABELS: Record<Stage, string> = {
  preparation: 'Preparation',
  documents: 'Documents',
  assessment: 'Test',
  interview: 'Interview',
  offer: 'Offer',
};
export const STAGES = Object.keys(STAGE_LABELS) as Stage[];

export const keyOf = ({ stage, state }: Status): StatusKey => `${stage}/${state}`;

export function statusOf(key: StatusKey): Status {
  const [stage, state] = key.split('/') as [Stage, State];
  return { stage, state };
}

export const statusLabel = (status: Status): string =>
  STATUS_LABELS[keyOf(status)] ?? 'Unknown status';

/** Whose turn it is. */
export type Situation = 'mine' | 'theirs' | 'closed';

export const SITUATION_LABELS: Record<Situation, string> = {
  mine: 'Your turn',
  theirs: 'Waiting for an answer',
  closed: 'Closed',
};

export const situationOf = ({ state }: Pick<Status, 'state'>): Situation =>
  state === 'to_do' ? 'mine' : state === 'waiting' ? 'theirs' : 'closed';

export const isOpen = (status: Pick<Status, 'state'>): boolean => situationOf(status) !== 'closed';

export interface NextStep {
  key: StatusKey;
  /** What happened, in the words of the person. */
  label: string;
}

const APPLIED: NextStep = { key: 'documents/waiting', label: 'I applied' };
const TEST: NextStep = { key: 'assessment/to_do', label: 'I was invited to a test' };
const INTERVIEW: NextStep = { key: 'interview/to_do', label: 'I was invited to an interview' };
const OFFER: NextStep = { key: 'offer/to_do', label: 'I received an offer' };

const ends = (stage: 'documents' | 'assessment' | 'interview'): NextStep[] => [
  { key: `${stage}/rejected`, label: 'They said no' },
  { key: `${stage}/no_answer`, label: 'They never answered' },
  { key: `${stage}/withdrawn`, label: 'I withdrew my application' },
];

/** What usually happens next; every other status can be chosen too. */
export function nextSteps(status: Status): NextStep[] {
  const { stage, state } = status;
  if (stage === 'preparation') {
    return state === 'to_do'
      ? [APPLIED, { key: 'preparation/withdrawn', label: 'I decided not to apply' }]
      : [{ key: 'preparation/to_do', label: 'I want to apply after all' }, APPLIED];
  }
  if (stage === 'offer') {
    return state === 'to_do'
      ? [
          { key: 'offer/accepted', label: 'I accepted the offer' },
          { key: 'offer/declined', label: 'I declined the offer' },
          { key: 'offer/rejected', label: 'They took the offer back' },
        ]
      : [{ key: 'offer/to_do', label: 'The offer is open again' }];
  }
  if (!isOpen(status)) {
    return [
      { key: `${stage}/waiting`, label: 'I am waiting for an answer again' },
      TEST,
      INTERVIEW,
      OFFER,
    ];
  }
  if (state === 'to_do') {
    const label = stage === 'assessment' ? 'I took the test' : 'I had the interview';
    return [{ key: `${stage}/waiting`, label }, ...ends(stage)];
  }
  const another = (step: NextStep, name: string): NextStep => ({
    ...step,
    label: `I was invited to another ${name}`,
  });
  return [
    stage === 'assessment' ? another(TEST, 'test') : TEST,
    stage === 'interview' ? another(INTERVIEW, 'interview') : INTERVIEW,
    OFFER,
    ...ends(stage),
  ];
}

const DAY_HINT = 'Enter a day, such as 2026-09-30.';
const FUTURE_HINT = 'Enter a day that is not in the future.';
// The year comes first, because "08/09/2026" is another day in Paris than in New York.
const DAY_RE = /^(20[0-9]{2})([-/.])([0-9]{1,2})\2([0-9]{1,2})$/;

export const today = (): string => localIsoTime().slice(0, 10);

/** A day that exists as `YYYY-MM-DD`, or `null`. */
export function readDay(text: string): string | null {
  const [, year, , month, day] = DAY_RE.exec(text.trim()) ?? [];
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return year && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day)
    ? date.toISOString().slice(0, 10)
    : null;
}

/** A day that has come, or none when it is not known. */
export function checkDay(raw: string, latest: string = today()): Checked {
  const day = raw.trim() ? readDay(raw) : '';
  if (day === null) {
    return { error: DAY_HINT };
  }
  return day > latest ? { error: FUTURE_HINT } : { value: day };
}
