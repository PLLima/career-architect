/**
 * Checks for what the entries of the Career Database hold. The service checks the same when
 * it saves (`src/utils/entry_checks.py`); `tests/entry_examples.json` keeps both alike.
 */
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
