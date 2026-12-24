import { describe, expect, it } from 'vitest';
import examples from '../../../tests/application_examples.json';
import {
  STAGES,
  STATUS_KEYS,
  isOpen,
  keyOf,
  nextSteps,
  situationOf,
  statusLabel,
  statusOf,
} from './applicationStatus';
import { checkDay, checkStepDay, readDay } from './days';

const HINTS = {
  form: 'Enter a day, such as 2026-09-30.',
  future: 'Enter a day that is not in the future.',
};

describe('where an application can stand', () => {
  it('is the same as in the service, each with its own name', () => {
    expect(STATUS_KEYS).toEqual(
      Object.entries(examples.states).flatMap(([stage, states]) =>
        states.map((state) => `${stage}/${state}`),
      ),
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

  it('says whose turn it is', () => {
    expect(situationOf({ state: 'to_do' })).toBe('mine');
    expect(situationOf({ state: 'waiting' })).toBe('theirs');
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
    expect(labels('preparation/to_do')).toEqual(['I applied', 'I decided not to apply']);
    expect(labels('assessment/to_do')[0]).toBe('I took the test');
    expect(labels('interview/to_do')[0]).toBe('I had the interview');
    expect(labels('interview/waiting')).toContain('I was invited to another interview');
    expect(labels('offer/to_do')).toContain('I declined the offer');
    expect(labels('documents/no_answer')).toContain('I was invited to an interview');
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

  it('fits between the days of the steps around it', () => {
    const range = { after: '2026-12-01', before: '2026-12-10' };
    expect(checkStepDay('2026-12-10', range)).toEqual({ value: '2026-12-10' });
    expect(checkStepDay('', range)).toEqual({ value: '' });
    expect(checkStepDay('2026-11-30', range).error).toBe(
      'The step before is dated 2026-12-01. Enter that day or a later one.',
    );
    expect(checkStepDay('2026-12-11', range).error).toBe(
      'The next step is dated 2026-12-10. Enter that day or an earlier one.',
    );
  });
});
