/** Days as `YYYY-MM-DD`. The service checks the same (`check_day`). */
import type { Checked } from './contactChecks';
import { localIsoTime } from './localTime';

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

/** The days a step can have: not before the one before it, nor after the next one. */
export interface DayRange {
  after?: string;
  before?: string;
}

/** Checks a day of a step like {@link checkDay}, and that it fits the steps around it. */
export function checkStepDay(raw: string, { after = '', before = '' }: DayRange): Checked {
  const checked = checkDay(raw);
  if (!checked.value) {
    return checked;
  }
  if (checked.value < after) {
    return { error: `The step before is dated ${after}. Enter that day or a later one.` };
  }
  return before && checked.value > before
    ? { error: `The next step is dated ${before}. Enter that day or an earlier one.` }
    : checked;
}
