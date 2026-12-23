import { describe, expect, it } from 'vitest';
import { advanceProgress, formatDuration, stepLabel } from './runProgress';

const status = (step: number, message: string, detail?: string) => ({
  stage: 'any',
  message,
  detail,
  step,
  step_count: 9,
});

describe('advanceProgress', () => {
  it('keeps what is finished, and how long it took', () => {
    const first = advanceProgress(null, status(1, 'Researching Acme...', 'Looking it up.'), 1000);
    expect(first).toMatchObject({ step: 1, detail: 'Looking it up.', startedAt: 1000 });
    expect(first?.finished).toEqual([]);

    const second = advanceProgress(first, status(2, 'Reading your Career Database...'), 7000);
    expect(second).toMatchObject({ step: 2, detail: '', startedAt: 1000, messageAt: 7000 });
    expect(second?.finished).toEqual([{ message: 'Researching Acme', milliseconds: 6000 }]);
    expect(second && stepLabel(second)).toBe('Step 2 of 9');
  });

  it('is not changed by a status without a step', () => {
    expect(advanceProgress(null, { stage: 'any', message: 'Hello' }, 0)).toBeNull();
    const first = advanceProgress(null, status(1, 'Researching Acme...'), 0);
    expect(advanceProgress(first, { stage: 'any', message: 'Hello' }, 5)).toBe(first);
  });
});

describe('formatDuration', () => {
  it.each([
    [-300, '0 s'],
    [8400, '8 s'],
    [59_700, '1 min 0 s'],
    [65_000, '1 min 5 s'],
  ])('writes %i ms as %s', (milliseconds, expected) => {
    expect(formatDuration(milliseconds)).toBe(expected);
  });
});
