/**
 * Numbers and months that somebody can add to what they look for. All are optional. The service
 * checks the same (`src/api/digest_wishes.py`), and `tests/digest_wishes_examples.json` keeps
 * both alike.
 */
import type { DigestSettings, MonthSpan, PayPeriod } from '../api/digestTypes';
import type { Check } from './contactChecks';
import { checkWholeNumber, readMonth } from './entryChecks';

export const MAX_COUNTRIES = 50;
export const MAX_REGIONS = 100;
export const MAX_PAY = 100_000_000;
/** In months. */
export const MAX_DURATION = 60;
/** In years. */
export const MAX_EXPERIENCE = 40;

/** How many days ago a job was posted at most. */
export const AGES = [1, 3, 7, 14, 30, 60] as const;

/** The currencies that the app can read in a job. */
export const CURRENCIES = [
  ...['AED', 'ARS', 'AUD', 'BRL', 'CAD', 'CHF', 'CLP', 'CNY', 'COP', 'CZK', 'DKK', 'EUR', 'GBP'],
  ...['HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KES', 'KRW', 'MXN', 'MYR', 'NGN', 'NOK', 'NZD'],
  ...['PEN', 'PHP', 'PLN', 'RON', 'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'USD', 'ZAR'],
];

/** A check for a field that can also stay empty. */
const optional =
  (check: Check): Check =>
  (raw) =>
    raw.trim() ? check(raw) : { value: '' };

export const checkExperience = optional(checkWholeNumber(0, MAX_EXPERIENCE));
export const checkLeastMonths = optional(checkWholeNumber(1, MAX_DURATION));

export const checkPay: Check = optional((raw) => {
  const checked = checkWholeNumber(1, MAX_PAY)(raw);
  return checked.error
    ? { error: 'Enter a whole number without commas or points, such as 1200.' }
    : checked;
});

const numberOf = (text: string): number | null => (text.trim() ? Number(text) : null);

/** The longest duration, which cannot be under the shortest one. */
export const checkMostMonths =
  (least: string): Check =>
  (raw) => {
    const checked = checkLeastMonths(raw);
    const isShorter =
      checked.value && checkLeastMonths(least).value && Number(checked.value) < Number(least);
    return isShorter ? { error: 'This is less than the shortest duration.' } : checked;
  };

export const checkFirstMonth: Check = (raw) => {
  const month = raw.trim() ? readMonth(raw) : '';
  return month === null ? { error: 'Enter a month, such as 2027-03.' } : { value: month };
};

/** The last month, which cannot come before the first one. */
export const checkLastMonth =
  (first: string): Check =>
  (raw) => {
    const checked = checkFirstMonth(raw);
    return checked.value && checked.value < (readMonth(first) ?? '')
      ? { error: 'This is before the first month.' }
      : checked;
  };

/** What was entered, once nothing is wrong with it. Without an amount, the pay does not matter. */
export const readPay = (
  amount: string,
  currency: string,
  per: PayPeriod | '',
): DigestSettings['pay'] =>
  amount.trim() && currency && per ? { amount: Number(amount), currency, per } : null;

export const readStarts = (first: string, last: string): DigestSettings['starts'] =>
  first.trim() || last.trim()
    ? { first: readMonth(first) ?? '', last: readMonth(last) ?? '' }
    : null;

export const readDuration = (least: string, most: string): MonthSpan | null =>
  least.trim() || most.trim()
    ? { least: numberOf(least) ?? 1, most: numberOf(most) ?? MAX_DURATION }
    : null;

export const readExperience = numberOf;
