import { describe, expect, it } from 'vitest';
import examples from '../../../tests/application_examples.json';
import {
  STAGES,
  STATUS_KEYS,
  applyingStep,
  canHaveSent,
  currentLabel,
  dayAfter,
  dayBefore,
  isOpen,
  keyOf,
  nextSteps,
  situationOf,
  statusLabel,
  stepLabel,
  statusOf,
} from './applicationStatus';
import type { Stage } from '../api/applicationTypes';
import { checkDay, checkStepDay, readDay } from './days';

const HINTS = {
  form: 'Enter a day, such as 2026-09-30.',
  future: 'Enter a day that is not in the future.',
};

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

  it.each(STATUS_KEYS)('offers possible steps from %s, never the same one unless it repeats', (key) => {
    const steps = nextSteps(statusOf(key));
    expect(steps.length).toBeGreaterThan(0);
    expect(new Set(steps.map((step) => step.label)).size).toBe(steps.length);
    for (const step of steps) {
      expect(STATUS_KEYS).toContain(step.key);
      expect(keyOf(statusOf(step.key))).toBe(step.key);
      expect(step.key).not.toBe(key);
    }
  });

  it('words the steps for where the application is', () => {
    const labels = (key: (typeof STATUS_KEYS)[number]) =>
      nextSteps(statusOf(key)).map(({ label }) => label);
    expect(labels('preparation/to_do')).toEqual([
      'I applied',
      'I decided not to apply',
      'The posting closed before I applied',
    ]);
    expect(labels('assessment/to_do')[0]).toBe('I took the test');
    expect(labels('interview/to_do')[0]).toBe('I had the interview');
    expect(labels('interview/waiting')).toContain('I was invited to another interview');
    expect(labels('offer/to_do')).toContain('I declined the offer');
    expect(labels('documents/no_answer')).toContain('I was invited to an interview');
    expect(labels('documents/waiting')).toContain('They asked for more information');
    expect(labels('documents/to_do')[0]).toBe('I sent the information');
    expect(labels('offer/to_do')).toContain('I asked to discuss the offer');
    expect(labels('offer/waiting')).toContain('They answered about the offer');
    expect(labels('offer/accepted')).toContain('They withdrew the offer');
    expect(labels('offer/declined')).not.toContain('They withdrew the offer');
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
