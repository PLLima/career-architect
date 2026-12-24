import { describe, expect, it } from 'vitest';
import examples from '../../../tests/entry_examples.json';
import { checkRequired } from './contactChecks';
import {
  checkCourseworkEnd,
  checkEnd,
  checkIssued,
  checkStart,
  checkSubCategory,
  checkTexts,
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
    for (const [typed, month] of examples.readMonth) {
      expect(readMonth(typed), typed).toBe(month);
    }
    for (const typed of ['Mars 2025', '13/2025', '9/25', 'se 2025', '20259', '2025 fall', '09']) {
      expect(readMonth(typed), typed).toBeNull();
    }
  });

  it('needs a name in one language, and none that is too long', () => {
    expect(checkTexts({ en: ' ', fr: '' }, 'en', 'the title')).toBe('Enter the title.');
    expect(checkTexts({ 'pt-br': 'Xadrez' }, 'en', 'the title')).toBeUndefined();
    expect(checkTexts({}, 'en')).toBeUndefined();
    const long = 'a'.repeat(301);
    expect(checkTexts({ en: long }, 'en')).toBe('Use at most 300 characters.');
    expect(checkTexts({ en: 'Chess', fr: long }, 'en')).toBe('Use at most 300 characters. (FR)');
  });

  it('writes the group of a skill like the one that exists', () => {
    const check = checkSubCategory([
      { value: 'Languages', keywords: ['Langages de programmation'] },
      { value: 'Tools & Environments' },
    ]);
    expect(check(' languages ')).toEqual({ value: 'Languages' });
    expect(check('langages de programmation')).toEqual({ value: 'Languages' });
    expect(check('Data  Tools')).toEqual({ value: 'Data Tools' });
    expect(check(' ')).toEqual({ error: 'Enter the sub-category.' });
    expect(checkRequired('the name', 3)('Acme')).toEqual({ error: 'Use at most 3 characters.' });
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
