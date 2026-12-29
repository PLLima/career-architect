import { describe, expect, it } from 'vitest';
import examples from '../../../tests/application_examples.json';
import {
  STAGES,
  STAGE_LABELS,
  STATUS_KEYS,
  type StatusKey,
  applyingStep,
  asksWhatWasSent,
  canHaveSent,
  currentLabel,
  dayAfter,
  dayBefore,
  isOpen,
  isWayOut,
  keyOf,
  nextSteps,
  situationOf,
  statusLabel,
  stepLabel,
  statusOf,
} from './applicationStatus';
import type { Stage } from '../api/applicationTypes';
import { SOURCE_LABELS } from '../components/applications/applicationMeta';
import { stageTrack } from './stageTrack';
import { checkDay, checkStepDay, readDay } from './days';

const HINTS = {
  form: 'Enter a day, such as 2026-09-30.',
  future: 'Enter a day that is not in the future.',
};

describe('how a position was found', () => {
  it('has a name for every way that the service knows, in the same order', () => {
    expect(Object.keys(SOURCE_LABELS)).toEqual(examples.choices.source);
    expect(SOURCE_LABELS.job_digest).toBe('Job Digest');
  });
});

describe('where an application can stand', () => {
  it('is the same as in the service, each with its own name', () => {
    expect([...STATUS_KEYS].sort()).toEqual(
      Object.entries(examples.states)
        .flatMap(([stage, states]) => states.map((state) => `${stage}/${state}`))
        .sort(),
    );
    expect(STAGES).toEqual(Object.keys(examples.states));
    expect(new Set(STATUS_KEYS.map((key) => statusLabel(statusOf(key)))).size).toBe(
      STATUS_KEYS.length,
    );
    for (const key of STATUS_KEYS) {
      const status = statusOf(key);
      expect(isOpen(status), key).toBe(examples.openStates.includes(status.state));
    }
    expect(statusLabel({ stage: 'offer', state: 'no_answer' })).toBe('Unknown status');
  });

  it.each([
    ['preparation/to_do', 'Not applied yet', 'Documents to prepare'],
    ['preparation/withdrawn', 'Not used', 'Withdrawn before sending documents'],
    [
      'preparation/canceled',
      'Closed before you applied',
      'Position canceled before you sent documents',
    ],
  ] as const)('has another name for %s once a test or an interview came first', (key, usual, later) => {
    const status = statusOf(key);
    expect(statusLabel(status)).toBe(usual);
    expect(statusLabel(status, [{ stage: 'preparation' }])).toBe(usual);
    expect(statusLabel(status, [{ stage: 'assessment' }])).toBe(later);
  });

  it('asks for more information only when documents were sent before', () => {
    const status = statusOf('documents/to_do');
    expect(statusLabel(status)).toBe('More information to send');
    expect(statusLabel(status, [{ stage: 'documents' }])).toBe('More information to send');
    expect(statusLabel(status, [{ stage: 'interview' }])).toBe('Documents to send');
    const history = [statusOf('interview/waiting'), statusOf('preparation/to_do'), status];
    expect(history.map((_, index) => stepLabel(history, index))).toEqual([
      'Awaiting the interview result',
      'Documents to prepare',
      'Documents to send',
    ]);
    expect(currentLabel({ status, history })).toBe('Documents to send');
  });

  it('has nothing sent before the documents, and keeps what was sent afterwards', () => {
    const at = (...stages: Stage[]) => canHaveSent(stages.map((stage) => ({ stage })));
    expect(at('preparation')).toBe(false);
    expect(at('assessment', 'preparation')).toBe(false);
    expect(at('assessment')).toBe(true);
    expect(at('assessment', 'preparation', 'documents')).toBe(true);
    expect(at('documents', 'interview', 'preparation')).toBe(true);
  });

  it('says whose turn it is', () => {
    expect(situationOf({ state: 'to_do' })).toBe('mine');
    expect(situationOf({ state: 'waiting' })).toBe('theirs');
    expect(situationOf({ state: 'waitlisted' })).toBe('theirs');
    expect(situationOf({ state: 'declined' })).toBe('closed');
  });

  it.each(STATUS_KEYS)('offers possible steps from %s, and few enough to take in', (key) => {
    const before = ['preparation/to_do', 'documents/waiting', 'interview/waiting', 'offer/accepted'];
    // Whatever happened before it.
    for (let taken = 0; taken <= before.length; taken += 1) {
      const history = [...(before.slice(0, taken) as StatusKey[]), key].map(statusOf);
      const steps = nextSteps(history);
      expect(steps.length).toBeGreaterThan(0);
      expect(steps.length).toBeLessThanOrEqual(9);
      expect(new Set(steps.map((step) => step.label)).size).toBe(steps.length);
      expect(new Set(steps.map((step) => step.key)).size).toBe(steps.length);
      for (const step of steps) {
        expect(STATUS_KEYS).toContain(step.key);
        expect(step.key).not.toBe(key);
      }
      // The ways out come after the ways forward.
      expect(steps.map(isWayOut)).toEqual(steps.map(isWayOut).sort());
    }
  });

  it('words the steps for where the application is', () => {
    const labels = (...keys: StatusKey[]) => nextSteps(keys.map(statusOf)).map(({ label }) => label);
    expect(labels()).toEqual(labels('preparation/to_do'));
    expect(labels('preparation/to_do')).toEqual([
      'I applied',
      'I have a test first',
      'I have an interview first',
      'I decided not to apply',
      'The posting closed before I applied',
    ]);
    expect(labels('preparation/withdrawn')).toEqual(['I want to apply after all', 'I applied']);
    expect(labels('documents/waiting')).toEqual([
      'I was invited to an interview',
      'I was invited to a test',
      'They asked for more information',
      'They have checks to do first',
      'I received an offer',
      'They said no',
      'They never answered',
      'I withdrew my application',
      'They canceled the position',
    ]);
    // Nothing was sent yet.
    expect(labels('assessment/waiting')).toEqual([
      'I was invited to an interview',
      'I was invited to another test',
      'They asked for my documents',
      'They have checks to do first',
      'They put me on a waiting list',
      'I received an offer',
      'They said no',
      'They never answered',
      'I decided not to go on',
    ]);
    expect(labels('documents/waiting', 'interview/waiting')).toContain('They canceled the position');
    expect(labels('documents/waiting', 'interview/waiting')).not.toContain(
      'They asked for my documents',
    );
    expect(labels('documents/to_do')[0]).toBe('I sent my documents');
    expect(labels('documents/waiting', 'documents/to_do')[0]).toBe('I sent the information');
    expect(labels('interview/waiting', 'preparation/canceled')[0]).toBe('I want to go on after all');
    expect(labels('documents/no_answer')).toContain('I was invited to an interview');
    expect(labels('documents/waiting', 'interview/waitlisted')).toEqual([
      'I received an offer',
      'I was invited to another interview',
      'I was invited to a test',
      'They have checks to do first',
      'The list ended',
      'I withdrew my application',
      'They said no',
    ]);
    expect(labels('documents/waiting', 'offer/to_do')).toEqual([
      'I accepted the offer',
      'I asked to discuss the offer',
      'They have checks to do first',
      'I declined the offer',
      'They withdrew the offer',
    ]);
    expect(labels('offer/waiting')).toContain('They answered about the offer');
    expect(labels('documents/waiting', 'offer/accepted')).toEqual([
      'They have checks to do first',
      'The offer is open again',
      'They withdrew the offer',
    ]);
    expect(labels('offer/declined')).toEqual(['The offer is open again']);
    // An offer that is over is not final once the checks are done.
    expect(labels('offer/rejected', 'checks/waiting')[0]).toBe('I received an offer');
  });

  /** Real ways to a job: what happened, step by step, and where the application is then. */
  it.each<{ order: string; start: StatusKey; steps: [string, string][]; row: string }>([
    {
      order: 'a civil service exam',
      start: 'assessment/to_do',
      steps: [
        ['I took the test', 'Awaiting the test result'],
        ['I was invited to another test', 'Test to take'],
        ['I took the test', 'Awaiting the test result'],
        ['They put me on a waiting list', 'On a waiting list after the test'],
        ['They asked for my documents', 'Documents to prepare'],
        ['I sent my documents', 'Sent, awaiting an answer'],
        ['They have checks to do first', 'Checks to complete'],
        ['I did my part', 'Awaiting the result of the checks'],
        ['I received an offer', 'Offer to answer'],
        ['I accepted the offer', 'Offer accepted'],
      ],
      row: 'Test, Preparation, Documents, Checks, (Interview), Offer*',
    },
    {
      order: 'a job that needs a visa',
      start: 'preparation/to_do',
      steps: [
        ['I applied', 'Sent, awaiting an answer'],
        ['I was invited to an interview', 'Interview to attend'],
        ['I had the interview', 'Awaiting the interview result'],
        ['I received an offer', 'Offer to answer'],
        ['I accepted the offer', 'Offer accepted'],
        ['They have checks to do first', 'Checks to complete'],
        ['I did my part', 'Awaiting the result of the checks'],
        ['They need something else from me', 'Checks to complete'],
        ['I did my part', 'Awaiting the result of the checks'],
        ['The offer is final', 'Offer accepted'],
      ],
      row: 'Preparation, Documents, (Test), Interview, Checks, Offer*',
    },
    {
      order: 'a working trial, without documents',
      start: 'preparation/to_do',
      steps: [
        ['I have a test first', 'Test to take'],
        ['I took the test', 'Awaiting the test result'],
        ['I received an offer', 'Offer to answer'],
        ['I accepted the offer', 'Offer accepted'],
      ],
      row: 'Preparation, Test, (Documents), (Interview), Offer*',
    },
    {
      order: 'somebody who was headhunted',
      start: 'interview/to_do',
      steps: [
        ['I had the interview', 'Awaiting the interview result'],
        ['I was invited to another interview', 'Interview to attend'],
        ['I had the interview', 'Awaiting the interview result'],
        ['I received an offer', 'Offer to answer'],
        ['They asked for my documents', 'Documents to prepare'],
        ['I sent my documents', 'Sent, awaiting an answer'],
        // Nobody accepted it yet.
        ['The offer is final', 'Offer to answer'],
        ['I accepted the offer', 'Offer accepted'],
      ],
      row: 'Interview, Preparation, Documents, Offer*',
    },
    {
      order: 'an app job',
      start: 'preparation/to_do',
      steps: [
        ['I applied', 'Sent, awaiting an answer'],
        ['They have checks to do first', 'Checks to complete'],
        ['I did my part', 'Awaiting the result of the checks'],
        ['I received an offer', 'Offer to answer'],
        ['I accepted the offer', 'Offer accepted'],
      ],
      row: 'Preparation, Documents, Checks, (Test), (Interview), Offer*',
    },
    {
      order: 'a waiting list that ended',
      start: 'preparation/to_do',
      steps: [
        ['I applied', 'Sent, awaiting an answer'],
        ['I was invited to a test', 'Test to take'],
        ['I took the test', 'Awaiting the test result'],
        ['They put me on a waiting list', 'On a waiting list after the test'],
        ['The list ended', 'No answer after the test'],
      ],
      row: 'Preparation, Documents, Test*, (Interview), (Offer)',
    },
  ])('leads through $order without a wrong word', ({ start, steps, row }) => {
    const history = [statusOf(start)];
    let asked = 0;
    for (const [label, status] of steps) {
      const step = nextSteps(history).find((choice) => choice.label === label);
      expect(step, `“${label}” after ${history.map(keyOf).join(', ')}`).toBeDefined();
      const next = statusOf(step!.key);
      asked += asksWhatWasSent(history, next) ? 1 : 0;
      history.push(next);
      expect(stepLabel(history, history.length - 1)).toBe(status);
    }
    // What was sent is asked once, and only when something was.
    expect(asked).toBe(history.some(({ stage }) => stage === 'documents') ? 1 : 0);
    expect(
      stageTrack(history)
        .map(({ stage, look }) => {
          const name = STAGE_LABELS[stage];
          return look === 'current' ? `${name}*` : look === 'passed' ? name : `(${name})`;
        })
        .join(', '),
    ).toBe(row);
  });

  it('asks what was sent with the first documents, not when they are only asked for', () => {
    const asks = (next: StatusKey, ...keys: StatusKey[]) =>
      asksWhatWasSent(keys.map(statusOf), statusOf(next));
    expect(asks('documents/waiting', 'preparation/to_do')).toBe(true);
    expect(asks('documents/rejected', 'interview/waiting')).toBe(true);
    expect(asks('interview/to_do', 'preparation/to_do')).toBe(false);
    expect(asks('documents/to_do', 'preparation/to_do')).toBe(false);
    expect(asks('documents/waiting', 'preparation/to_do', 'documents/to_do')).toBe(true);
    expect(asks('documents/waiting', 'documents/waiting', 'documents/to_do')).toBe(false);
  });
});

describe('the days of the steps', () => {
  const read = (steps: (string | number)[][]) =>
    steps.map(([stage, date]) => ({ stage: stage as Stage, date: String(date) }));

  it.each(examples.orders)('fit together like in the service: $steps', ({ steps, wrong, after }) => {
    const history = read(steps);
    const errors = history.map(({ stage, date }, index) =>
      stage === 'preparation'
        ? undefined
        : checkStepDay(date, { after: dayBefore(history, index) }).error,
    );
    expect(errors.findIndex(Boolean)).toBe(wrong ?? -1);
    if (wrong !== undefined) {
      expect(errors[wrong]).toBe(`The step before is dated ${after}. Enter that day or a later one.`);
    }
  });

  it('are not after the step that follows either', () => {
    const history = read([
      ['preparation', '2026-12-20'],
      ['documents', ''],
      ['assessment', ''],
      ['interview', '2026-12-10'],
    ]);
    expect(applyingStep(history)).toBe(1);
    expect(dayBefore(history, 3)).toBe('');
    const range = { before: dayAfter(history, 1) };
    expect(checkStepDay('2026-12-10', range)).toEqual({ value: '2026-12-10' });
    expect(checkStepDay('2026-12-11', range).error).toBe(
      'The next step is dated 2026-12-10. Enter that day or an earlier one.',
    );
    expect(checkStepDay('soon', range).error).toBe(HINTS.form);
    expect(dayAfter(history, 3)).toBe('');
  });
});

describe('a day', () => {
  it.each(examples.days)('$typed is checked like in the service', ({ typed, stored, error }) => {
    const checked = checkDay(typed, examples.today);
    expect(checked).toEqual(error ? { error: HINTS[error as 'form'] } : { value: stored });
  });

  it('is today at the latest, and read only when it is whole', () => {
    expect(checkDay('2099-12-31').error).toBe(HINTS.future);
    expect(readDay('2026-02-29')).toBeNull();
    expect(readDay('2024/2/29')).toBe('2024-02-29');
    expect(readDay('2026')).toBeNull();
  });
});
