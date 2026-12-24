/**
 * Checks for what the entries of the Career Database hold. The service checks the same when
 * it saves (`src/utils/entry_checks.py`); `tests/entry_examples.json` keeps both alike.
 */
import { PROFILE_LOCALES, type LocalizedString, type ProfileLocale } from '../api/profileTypes';
import type { Check, Checked } from './contactChecks';

export const FIRST_YEAR = 1900;
export const LAST_YEAR = 2099;

const START_HINT = 'Enter the month it started, such as 2025-09.';
const END_HINT = 'Enter the month it ended, such as 2026-06, or select Present.';
const COURSEWORK_HINT = 'Enter the month the coursework ends, such as 2026-06.';
const ISSUED_HINT = 'Add the month it was issued, such as 2026-06.';
const PERIOD_HINT = 'The end cannot be before the start.';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const monthOf = (year: number, month: number): string =>
  `${year}-${String(month).padStart(2, '0')}`;

/** Where an entry stands on the website, from the front. */
export const MAX_POSITION = 999;

/** Most characters of a name or a title, and of the group of a skill. */
export const MAX_LINE_CHARS = 300;
const MAX_GROUP_CHARS = 120;

const tooLong = (max: number) => `Use at most ${max} characters.`;

/**
 * What is wrong with a name or a title: one that is needed (`what`) is there in at least one
 * language, and none is too long. An error in a language that is not shown says which.
 */
export function checkTexts(
  texts: LocalizedString,
  shown: ProfileLocale,
  what?: string,
): string | undefined {
  if (what && !PROFILE_LOCALES.some((locale) => texts[locale]?.trim())) {
    return `Enter ${what}.`;
  }
  const long = [shown, ...PROFILE_LOCALES].find(
    (locale) => (texts[locale]?.trim().length ?? 0) > MAX_LINE_CHARS,
  );
  return (
    long && `${tooLong(MAX_LINE_CHARS)}${long === shown ? '' : ` (${long.toUpperCase()})`}`
  );
}

/** One line of text that is needed. */
export const checkRequired =
  (what: string, max: number): Check =>
  (raw) => {
    const value = raw.trim().replace(/[ \t]+/g, ' ');
    return !value
      ? { error: `Enter ${what}.` }
      : value.length > max
        ? { error: tooLong(max) }
        : { value };
  };

/** The group of a skill, written like the group that exists already. */
export const checkSubCategory =
  (existing: readonly string[]): Check =>
  (raw) => {
    const checked = checkRequired('the sub-category', MAX_GROUP_CHARS)(raw);
    const same = existing.find(
      (group) => group.toLowerCase() === checked.value?.toLowerCase(),
    );
    return same ? { value: same } : checked;
  };

/** A whole number from `min` to `max`. */
export const checkWholeNumber =
  (min: number, max: number): Check =>
  (raw) => {
    const text = raw.trim();
    const number = Number(text);
    return /^\d+$/.test(text) && number >= min && number <= max
      ? { value: String(number) }
      : { error: `Enter a whole number from ${min} to ${max}.` };
  };

/** The ways people write a month, as `YYYY-MM`: "9/2025", "2025.09", "202509", "Sep 2025". */
export function readMonth(text: string): string | null {
  const typed = text.trim();
  const [, year, month] =
    /^(\d{4})[-/. ](\d{1,2})$/.exec(typed) ?? /^(\d{4})(\d{2})$/.exec(typed) ?? [];
  const [, monthFirst, yearLast] = /^(\d{1,2}|\p{L}{3,9})\.?[-/. ](\d{4})$/u.exec(typed) ?? [];
  const named = MONTH_NAMES.findIndex((name) =>
    name.toLowerCase().startsWith((monthFirst ?? '?').toLowerCase()),
  );
  const chosenYear = Number(year ?? yearLast);
  const chosenMonth = named >= 0 ? named + 1 : Number(month ?? monthFirst);
  return chosenYear >= FIRST_YEAR &&
    chosenYear <= LAST_YEAR &&
    chosenMonth >= 1 &&
    chosenMonth <= 12
    ? monthOf(chosenYear, chosenMonth)
    : null;
}

const checkMonth = (raw: string, hint: string, isRequired: boolean): Checked => {
  const value = raw.trim() ? readMonth(raw) : '';
  return value === null || (isRequired && !value) ? { error: hint } : { value };
};

const notBefore = (start: string, end: Checked): Checked =>
  end.value && readMonth(start) && end.value < start ? { error: PERIOD_HINT } : end;

export const checkStart: Check = (raw) => checkMonth(raw, START_HINT, true);

/** The end of something that has ended. */
export const checkEnd =
  (start: string): Check =>
  (raw) =>
    notBefore(start, checkMonth(raw, END_HINT, true));

export const checkCourseworkEnd =
  (start: string): Check =>
  (raw) =>
    notBefore(start, checkMonth(raw, COURSEWORK_HINT, false));

export const checkIssued: Check = (raw) => checkMonth(raw, ISSUED_HINT, true);
