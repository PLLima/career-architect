import {
  type CountryCode,
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js/max';
import examples from 'libphonenumber-js/mobile/examples';
import type { SelectOption } from '../components/ui/SelectMenu';

export type PhoneCountry = CountryCode | '';

/** A phone number as people type it: its country, and the number as written there. */
export interface TypedPhone {
  country: PhoneCountry;
  number: string;
}

/** The country meant by a calling code that several share. */
const MAIN_COUNTRIES: Record<string, CountryCode> = {
  1: 'US',
  7: 'RU',
  39: 'IT',
  44: 'GB',
  47: 'NO',
  61: 'AU',
  212: 'MA',
  262: 'RE',
  290: 'SH',
  358: 'FI',
  590: 'GP',
  599: 'CW',
};

let countryByCode: Map<string, CountryCode> | undefined;

const mainCountry = (code: string): CountryCode | undefined => {
  countryByCode ??= new Map([
    ...getCountries().map((country) => [getCountryCallingCode(country) as string, country] as const),
    ...Object.entries(MAIN_COUNTRIES),
  ]);
  return countryByCode.get(code);
};

const parse = (text: string, country?: PhoneCountry) =>
  parsePhoneNumberFromString(text, {
    ...(country && { defaultCountry: country }),
    extract: false,
  });

/** Every country with its calling code, by name. */
export function phoneCountries(): SelectOption<PhoneCountry>[] {
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  return getCountries()
    .map((code) => ({
      value: code,
      label: names.of(code) ?? code,
      detail: `+${getCountryCallingCode(code)}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

/**
 * The country of a number written with its `+` code, and the number without that code. A
 * wrong number still has a country. `null` while no code can be recognized.
 */
export function splitCallingCode(text: string): TypedPhone | null {
  const digits = /^\s*\+\s*(\d.*)$/.exec(text)?.[1];
  if (!digits) {
    return null;
  }
  // No calling code is the beginning of another one.
  for (let length = 1; length <= 3; length += 1) {
    const country = mainCountry(digits.slice(0, length));
    if (country) {
      return {
        country: parse(text)?.country ?? country,
        number: digits.slice(length).replace(/^[\s.)-]+/, ''),
      };
    }
  }
  return null;
}

/** The parts of a stored number; one whose country cannot be told stays whole. */
export function readPhone(stored: string): TypedPhone {
  const phone = parse(stored);
  return phone?.isValid() && phone.country
    ? { country: phone.country, number: phone.formatNational() }
    : (splitCallingCode(stored) ?? { country: '', number: stored });
}

/** The number to store. A wrong one keeps what was typed, for `checkPhone` to refuse. */
export function joinPhone({ country, number }: TypedPhone): string {
  const text = number.trim();
  if (!text || !country) {
    return text;
  }
  return (
    parse(text, country)?.formatInternational() ??
    (text.startsWith('+') ? text : `+${getCountryCallingCode(country)} ${text}`)
  );
}

/** How a number of `country` looks, e.g. "06 12 34 56 78". */
export function exampleNumber(country: PhoneCountry): string {
  return country && isSupportedCountry(country)
    ? (getExampleNumber(country, examples)?.formatNational() ?? '')
    : '';
}
