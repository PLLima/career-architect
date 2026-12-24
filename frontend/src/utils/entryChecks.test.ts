import { describe, expect, it } from 'vitest';
import examples from '../../../tests/entry_examples.json';
import {
  checkCourseworkEnd,
  checkEnd,
  checkIssued,
  checkStart,
  checkWholeNumber,
  readMonth,
} from './entryChecks';

describe('what the entries hold', () => {
  it.each(examples.month.valid)('stores the month %j as %j', (typed, stored) => {
    expect(checkCourseworkEnd('')(typed)).toEqual({ value: stored });
    if (stored) {
      expect(checkStart(typed)).toEqual({ value: stored });
      expect(checkIssued(stored)).toEqual({ value: stored });
    }
  });

  it.each(examples.month.invalid)('refuses the month %j', (typed) => {
    for (const check of [checkStart, checkEnd(''), checkCourseworkEnd(''), checkIssued]) {
      expect(check(typed).error).toMatch(/^(Enter|Add) the month .+, such as \d{4}-\d{2}/);
    }
  });

  it('understands the usual ways to write a month', () => {
    for (const typed of [
      '2025-9', '2025/09', '2025.9', '202509', '9/2025', '09-2025', 'Sep 2025', 'sept. 2025',
      'SEPTEMBER 2025', ' september-2025 ',
    ]) {
      expect(readMonth(typed), typed).toBe('2025-09');
    }
    for (const typed of ['Mars 2025', '13/2025', '9/25', 'se 2025', '20259', '2025 fall', '09']) {
      expect(readMonth(typed), typed).toBeNull();
    }
  });

  it('takes only whole numbers of the range', () => {
    const { minimum, maximum, valid, invalid } = examples.wholeNumber;
    const check = checkWholeNumber(minimum, maximum);
    for (const [typed, stored] of valid) {
      expect(check(String(typed))).toEqual({ value: String(stored) });
    }
    for (const typed of invalid) {
      expect(check(typed), typed).toEqual({ error: 'Enter a whole number from 1 to 50.' });
    }
  });

  it('needs a start, and an end that is not before it', () => {
    expect(checkStart(' ').error).toMatch(/^Enter the month it started/);
    expect(checkEnd('2025-09')('').error).toMatch(/or select Present/);
    for (const [start, end] of examples.period.valid.filter(([, date]) => date)) {
      expect(checkEnd(start)(end)).toEqual({ value: end });
      expect(checkCourseworkEnd(start)(end)).toEqual({ value: end });
    }
    for (const [start, end] of examples.period.invalid) {
      expect(checkEnd(start)(end)).toEqual({ error: 'The end cannot be before the start.' });
      expect(checkCourseworkEnd(start)(end).error).toBe('The end cannot be before the start.');
    }
    // A wrong start is told once, under the start.
    expect(checkEnd('soon')('2025-09')).toEqual({ value: '2025-09' });
  });
});
