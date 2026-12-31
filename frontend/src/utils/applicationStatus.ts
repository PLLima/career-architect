/**
 * Where an application can stand, and the steps that lead there. The service allows the same
 * (`src/utils/application_status.py`); `tests/application_examples.json` keeps both alike.
 */
import type { Stage, State, StatusStep } from '../api/applicationTypes';

type Status = Pick<StatusStep, 'stage' | 'state'>;
export type StatusKey = `${Stage}/${State}`;

/** Every status with its name, by how far an application got. */
const STATUS_LABELS: Partial<Record<StatusKey, string>> = {
  'preparation/to_do': 'Not applied yet',
  'preparation/withdrawn': 'Not used',
  'preparation/canceled': 'Closed before you applied',
  'documents/to_do': 'More information to send',
  'documents/waiting': 'Sent, awaiting an answer',
  'documents/waitlisted': 'On a waiting list after applying',
  'documents/rejected': 'Rejected after document review',
  'documents/withdrawn': 'Withdrawn after applying',
  'documents/canceled': 'Position canceled after you applied',
  'documents/no_answer': 'No answer to the application',
  'assessment/to_do': 'Test to take',
  'assessment/waiting': 'Awaiting the test result',
  'assessment/waitlisted': 'On a waiting list after the test',
  'assessment/rejected': 'Rejected after the test',
  'assessment/withdrawn': 'Withdrawn at the test stage',
  'assessment/canceled': 'Position canceled at the test stage',
  'assessment/no_answer': 'No answer after the test',
  'interview/to_do': 'Interview to attend',
  'interview/waiting': 'Awaiting the interview result',
  'interview/waitlisted': 'On a waiting list after the interview',
  'interview/rejected': 'Rejected after the interview',
  'interview/withdrawn': 'Withdrawn at the interview stage',
  'interview/canceled': 'Position canceled at the interview stage',
  'interview/no_answer': 'No answer after the interview',
  'checks/to_do': 'Checks to complete',
  'checks/waiting': 'Awaiting the result of the checks',
  'checks/waitlisted': 'On a waiting list after the checks',
  'checks/rejected': 'Rejected after the checks',
  'checks/withdrawn': 'Withdrawn during the checks',
  'checks/canceled': 'Position canceled during the checks',
  'checks/no_answer': 'No answer after the checks',
  'offer/to_do': 'Offer to answer',
  'offer/waiting': 'Offer under discussion',
  'offer/accepted': 'Offer accepted',
  'offer/declined': 'Offer declined',
  'offer/rejected': 'Offer withdrawn by the employer',
};

/** Their names when a test, an interview or an offer came before the documents. */
const LATER_LABELS: Partial<Record<StatusKey, string>> = {
  'preparation/to_do': 'Documents to prepare',
  'preparation/withdrawn': 'Withdrawn before sending documents',
  'preparation/canceled': 'Position canceled before you sent documents',
};

export const STATUS_KEYS = Object.keys(STATUS_LABELS) as StatusKey[];

export const STAGE_LABELS: Record<Stage, string> = {
  preparation: 'Preparation',
  documents: 'Documents',
  assessment: 'Test',
  interview: 'Interview',
  checks: 'Checks',
  offer: 'Offer',
};
/** By how far an application got. The order they come in is up to each one (`stageTrack.ts`). */
export const STAGES = Object.keys(STAGE_LABELS) as Stage[];

export const keyOf = ({ stage, state }: Status): StatusKey => `${stage}/${state}`;

export function statusOf(key: StatusKey): Status {
  const [stage, state] = key.split('/') as [Stage, State];
  return { stage, state };
}

type Visit = Pick<Status, 'stage'>;

const wasAt = (steps: readonly Visit[], stage: Stage): boolean =>
  steps.some((step) => step.stage === stage);
/** Whether anything happened besides hearing of the position. */
const hasBegun = (steps: readonly Visit[]): boolean =>
  steps.some(({ stage }) => stage !== 'preparation');

/**
 * Whether documents can have been sent. Preparing them after a test or an interview that came
 * first, or once more, takes nothing back.
 */
export const canHaveSent = (steps: readonly Visit[]): boolean =>
  wasAt(steps, 'documents') || steps.at(-1)?.stage !== 'preparation';

/** The name of a status, with the steps `before` it when they are known. */
export function statusLabel(status: Status, before?: readonly Visit[]): string {
  const key = keyOf(status);
  if (before && key === 'documents/to_do' && !wasAt(before, 'documents')) {
    return 'Documents to send';
  }
  const later = before && hasBegun(before) ? LATER_LABELS[key] : undefined;
  return later ?? STATUS_LABELS[key] ?? 'Unknown status';
}

/** The name of where an application stands. */
export const currentLabel = (application: {
  status: Status;
  history: readonly Status[];
}): string => statusLabel(application.status, application.history.slice(0, -1));

/** The name of a step of a history. */
export const stepLabel = (history: readonly Status[], index: number): string =>
  statusLabel(history[index], history.slice(0, index));

/** Whose turn it is. */
export type Situation = 'mine' | 'theirs' | 'closed';

export const SITUATION_LABELS: Record<Situation, string> = {
  mine: 'Your turn',
  theirs: 'Waiting for an answer',
  closed: 'Closed',
};
export const SITUATION_KEYS = Object.keys(SITUATION_LABELS) as Situation[];

const SITUATIONS: Partial<Record<State, Situation>> = {
  to_do: 'mine',
  waiting: 'theirs',
  waitlisted: 'theirs',
};

export const situationOf = ({ state }: Pick<Status, 'state'>): Situation =>
  SITUATIONS[state] ?? 'closed';

export const isOpen = (status: Pick<Status, 'state'>): boolean => situationOf(status) !== 'closed';

export interface NextStep {
  key: StatusKey;
  /** What happened, in the words of the person. */
  label: string;
  /** What also counts as it, where one word cannot say it. */
  hint?: string;
}

/** Few enough to take in at a glance; every other status is under "Something else". */
const MOST_STEPS = 9;

/** Whether a step ends the application without the job. */
export const isWayOut = ({ key }: NextStep): boolean =>
  key !== 'offer/accepted' && !isOpen(statusOf(key));

/** The choices, the ways forward first. The ways out that seldom happen give way to them. */
const choices = (forward: readonly NextStep[], out: readonly NextStep[] = []): NextStep[] => [
  ...forward,
  ...out.slice(0, MOST_STEPS - forward.length),
];

const DONE = {
  documents: 'I sent the information',
  assessment: 'I took the test',
  interview: 'I had the interview',
  checks: 'I did my part',
} as const;

/** The next steps that depend on what happened before, in the words that are true then. */
function stepsAfter(history: readonly Status[]) {
  const offer = history.filter(({ stage }) => stage === 'offer').at(-1)?.state;
  const isOffered = offer !== undefined && offer !== 'declined' && offer !== 'rejected';
  const hasSent = wasAt(history, 'documents');
  const another = (stage: Stage, first: string, next: string) =>
    wasAt(history, stage) ? next : first;
  return {
    isOffered,
    hasSent,
    sent: {
      key: 'documents/waiting',
      label: hasBegun(history) ? 'I sent my documents' : 'I applied',
    },
    asked: { key: 'preparation/to_do', label: 'They asked for my documents' },
    test: {
      key: 'assessment/to_do',
      label: `I was invited to ${another('assessment', 'a test', 'another test')}`,
      hint: 'an exam, a task or a trial day',
    },
    interview: {
      key: 'interview/to_do',
      label: `I was invited to ${another('interview', 'an interview', 'another interview')}`,
    },
    checks: {
      key: 'checks/to_do',
      label: 'They have checks to do first',
      hint: 'references, a medical exam or a visa',
    },
    // An offer that nobody accepted yet still has to be answered.
    offer: isOffered
      ? { key: offer === 'accepted' ? 'offer/accepted' : 'offer/to_do', label: 'The offer is final' }
      : { key: 'offer/to_do', label: 'I received an offer' },
    withdrew: hasSent && !isOffered ? 'I withdrew my application' : 'I decided not to go on',
  } satisfies Record<string, NextStep | string | boolean>;
}

/** What usually happens next, in any order of the stages; every other status can be chosen too. */
export function nextSteps(history: readonly Status[]): readonly NextStep[] {
  const status = history.at(-1) ?? statusOf('preparation/to_do');
  const { stage, state } = status;
  const after = stepsAfter(history);
  const { isOffered, hasSent, sent, asked, test, interview, checks, offer } = after;
  const documents = hasSent ? [] : [asked];

  if (stage === 'preparation') {
    const isFirst = !hasBegun(history);
    if (state !== 'to_do') {
      const label = isFirst ? 'I want to apply after all' : 'I want to go on after all';
      return [{ key: 'preparation/to_do', label }, sent];
    }
    return isFirst
      ? [
          sent,
          { ...test, label: 'I have a test first' },
          { ...interview, label: 'I have an interview first' },
          { key: 'preparation/withdrawn', label: 'I decided not to apply' },
          { key: 'preparation/canceled', label: 'The posting closed before I applied' },
        ]
      : [
          sent,
          interview,
          test,
          offer,
          { key: 'preparation/withdrawn', label: after.withdrew },
          { key: 'preparation/canceled', label: 'They canceled the position' },
        ];
  }

  if (stage === 'offer') {
    const reopened: NextStep = { key: 'offer/to_do', label: 'The offer is open again' };
    const lost: NextStep = { key: 'offer/rejected', label: 'They withdrew the offer' };
    if (state === 'accepted') {
      return [checks, ...documents, reopened, lost];
    }
    return isOpen(status)
      ? [
          { key: 'offer/accepted', label: 'I accepted the offer' },
          state === 'to_do'
            ? { key: 'offer/waiting', label: 'I asked to discuss the offer' }
            : { key: 'offer/to_do', label: 'They answered about the offer' },
          checks,
          ...documents,
          { key: 'offer/declined', label: 'I declined the offer' },
          lost,
        ]
      : [reopened];
  }

  const ends: NextStep[] = [
    { key: `${stage}/rejected`, label: 'They said no' },
    { key: `${stage}/no_answer`, label: 'They never answered' },
    { key: `${stage}/withdrawn`, label: after.withdrew },
    { key: `${stage}/canceled`, label: 'They canceled the position' },
  ];
  if (state === 'to_do') {
    const isFirstTime = stage === 'documents' && !wasAt(history.slice(0, -1), 'documents');
    const done = isFirstTime ? 'I sent my documents' : DONE[stage];
    return choices(
      [
        { key: `${stage}/waiting`, label: done },
        ...(stage === 'checks' ? [offer] : []),
        ...documents,
      ],
      ends,
    );
  }
  if (state === 'waitlisted') {
    const [rejected, , withdrawn] = ends;
    return choices(
      [offer, interview, test, checks, ...documents],
      [{ key: `${stage}/no_answer`, label: 'The list ended' }, withdrawn, rejected],
    );
  }
  if (!isOpen(status)) {
    const again: NextStep = {
      key: `${stage}/waiting`,
      label: 'I am waiting for an answer again',
    };
    return [again, interview, test, ...documents, offer];
  }

  const listed: NextStep = {
    key: `${stage}/waitlisted`,
    label: 'They put me on a waiting list',
  };
  const more = (label: string): NextStep => ({ key: `${stage}/to_do`, label });
  const met = [interview, test, ...documents, checks, listed, offer];
  const forward: Record<typeof stage, readonly NextStep[]> = {
    documents: isOffered
      ? [offer, checks, more('They asked for more information')]
      : [interview, test, more('They asked for more information'), checks, offer],
    assessment: met,
    interview: met,
    checks: [
      offer,
      more('They need something else from me'),
      ...(isOffered ? [] : [interview]),
      ...documents,
      listed,
    ],
  };
  return choices(forward[stage], ends);
}

/**
 * Whether to ask which documents were sent, and how: with the step that sends the first ones.
 * What was only asked for is not sent yet.
 */
export const asksWhatWasSent = (history: readonly Status[], next: Status): boolean =>
  next.stage === 'documents' &&
  next.state !== 'to_do' &&
  !history.some(({ stage, state }) => stage === 'documents' && state !== 'to_do');

type DatedStep = Pick<StatusStep, 'stage' | 'date'>;

/**
 * The day of the last dated step before `index`, or "". The preparation does not count: its
 * day is only when the app heard of the position, which can be after applying.
 */
export const dayBefore = (steps: readonly DatedStep[], index: number): string =>
  steps
    .slice(0, index)
    .filter(({ stage, date }) => stage !== 'preparation' && date)
    .at(-1)?.date ?? '';

/** The step that sent the documents, or -1. */
export const applyingStep = (steps: readonly DatedStep[]): number =>
  steps.findIndex(({ stage }) => stage === 'documents');

/** The day of the first dated step after `index`, or "". */
export const dayAfter = (steps: readonly DatedStep[], index: number): string =>
  steps.slice(index + 1).find(({ stage, date }) => stage !== 'preparation' && date)?.date ?? '';
