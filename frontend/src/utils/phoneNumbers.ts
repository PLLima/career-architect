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

/** The parts of a stored number; one whose country cannot be told stays whole. */
export function readPhone(stored: string): TypedPhone {
  const phone = parse(stored);
  return phone?.country
    ? { country: phone.country, number: phone.formatNational() }
    : { country: '', number: stored };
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

/** The country of a number typed or pasted with its `+` code. */
export function countryOf(number: string): PhoneCountry {
  return (number.trim().startsWith('+') && parse(number)?.country) || '';
}

/** How a number of `country` looks, e.g. "06 12 34 56 78". */
export function exampleNumber(country: PhoneCountry): string {
  return country && isSupportedCountry(country)
    ? (getExampleNumber(country, examples)?.formatNational() ?? '')
    : '';
}
