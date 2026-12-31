import { describe, expect, it } from 'vitest';
import examples from '../../../../tests/digest_wishes_examples.json';
import type { DigestSettings } from '../../api/digestTypes';
import { makeDigest, makeSettings } from '../../test/digest';
import type { Check } from '../../utils/contactChecks';
import {
  AGES,
  CURRENCIES,
  MAX_COUNTRIES,
  MAX_DURATION,
  MAX_EXPERIENCE,
  MAX_PAY,
  checkExperience,
  checkFirstMonth,
  checkLastMonth,
  checkLeastMonths,
  checkMostMonths,
  checkPay,
} from '../../utils/wantedNumbers';
import {
  CONTRACT_LABELS,
  HOURS_LABELS,
  PAY_PERIOD_LABELS,
  WORKPLACE_LABELS,
} from './digestMeta';
import { draftOf, settingsOf } from './wantedDraft';

/** A form with these wishes, which come from the service or were typed. */
const formWith = (wishes: object) =>
  draftOf(makeDigest({ settings: { ...makeSettings(), ...wishes } as DigestSettings }));

/** Whether a text field of the form has something wrong in it. */
function hasTypedError(wishes: object): boolean {
  const { pay, starts, lasts, experience } = formWith(wishes);
  const checks: [Check, string][] = [
    [checkPay, pay.amount],
    [checkFirstMonth, starts.first],
    [checkLastMonth(starts.first), starts.last],
    [checkLeastMonths, lasts.least],
    [checkMostMonths(lasts.least), lasts.most],
    [checkExperience, experience],
  ];
  return checks.some(([check, text]) => check(text).error !== undefined);
}

/** The order in which somebody chose the answers of a list says nothing. */
const inAnyOrder = (wishes: object) =>
  Object.fromEntries(
    Object.entries(wishes).map(([name, wish]) => [
      name,
      Array.isArray(wish) && name !== 'places' ? [...wish].sort() : wish,
    ]),
  );
const sentFor = (wishes: object) => inAnyOrder(settingsOf(formWith(wishes), makeDigest()));
const expected = (wishes: object) => inAnyOrder({ ...makeSettings(), ...wishes });

/** Whether something in it is no answer of its list, which the form cannot send. */
function isNotOffered(wishes: { pay?: { currency: string; per: string } }): boolean {
  const { pay } = wishes;
  return (
    JSON.stringify(sentFor(wishes)) !== JSON.stringify(expected(wishes)) ||
    // The lists of the pay hold nothing else.
    (pay !== undefined &&
      !(CURRENCIES.includes(pay.currency) && Object.keys(PAY_PERIOD_LABELS).includes(pay.per)))
  );
}

describe('the examples that the service is tested with, too', () => {
  it('knows the same limits and the same lists', () => {
    expect({
      countries: MAX_COUNTRIES,
      pay: MAX_PAY,
      duration: MAX_DURATION,
      experience: MAX_EXPERIENCE,
      ages: AGES,
    }).toEqual(examples.limits);
    expect(CURRENCIES).toEqual(examples.currencies);
    expect(Object.keys({ ...WORKPLACE_LABELS, ...CONTRACT_LABELS, ...HOURS_LABELS })).toHaveLength(9);
  });

  it.each(examples.valid)('shows and saves %j as it is', (wishes) => {
    expect(hasTypedError(wishes)).toBe(false);
    expect(sentFor(wishes)).toEqual(expected(wishes));
  });

  // Countries and regions are chosen from the lists of the service itself.
  it.each(examples.invalid.filter(({ wishes }) => !('places' in wishes)))(
    'never sends $wishes',
    ({ wishes }) => {
      expect(hasTypedError(wishes) || isNotOffered(wishes as object)).toBe(true);
    },
  );
});

describe('a form without an answer', () => {
  it('sends nothing for what does not matter', () => {
    const empty = formWith({});
    expect(settingsOf(empty, makeDigest())).toEqual(makeSettings());
    // A currency alone is no wish, and one of two limits is enough.
    const draft = {
      ...empty,
      pay: { amount: '', currency: 'EUR', per: 'month' as const },
      starts: { first: '', last: '2027-09' },
      lasts: { least: '4', most: '' },
    };
    expect(settingsOf(draft, makeDigest())).toMatchObject({
      pay: null,
      starts: { first: '', last: '2027-09' },
      lasts: { least: 4, most: MAX_DURATION },
    });
  });
});
