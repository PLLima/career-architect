/**
 * One way to write each country, however a person or a model writes it. The service has the
 * same list (`src/utils/country_names.py`) and rules (`src/utils/countries.py`).
 */
import { PROFILE_LOCALES, type LocalizedString, type ProfileLocale } from '../api/profileTypes';
import type { SelectOption } from '../components/ui/SelectMenu';
import data from './countryNames.json';

type CountryCode = keyof typeof data.names;

const NAMES = data.names as Record<string, string[]>;
const ALIASES = data.aliases as Record<string, string[] | undefined>;

/** `name` without accents, case and punctuation. */
const fold = (name: string): string =>
  (
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replaceAll('.', '')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(' ');

const CODES = new Map(
  Object.entries(NAMES).flatMap(([code, names]) =>
    [code, ...names, ...(ALIASES[code] ?? [])].map((name) => [fold(name), code] as const),
  ),
);

const OPTIONS = new Map<ProfileLocale, SelectOption[]>();

/** Every country by its name in `locale`, in order; a search finds the other names too. */
export function countryOptions(locale: ProfileLocale): SelectOption[] {
  const known = OPTIONS.get(locale);
  if (known) {
    return known;
  }
  const { compare } = new Intl.Collator(locale);
  const index = PROFILE_LOCALES.indexOf(locale);
  const options = Object.entries(NAMES)
    .map(([code, names]) => ({
      value: code,
      label: names[index],
      lang: locale,
      keywords: [...names, ...(ALIASES[code] ?? [])],
    }))
    .sort((a, b) => compare(a.label, b.label));
  OPTIONS.set(locale, options);
  return options;
}

/** The code of the country `text` names, also after a city ("Paris, France"). */
export function findCountry(text: string): CountryCode | null {
  const parts = [text, text.slice(text.lastIndexOf(',') + 1), text.split('(')[0]];
  const code = parts.map((part) => CODES.get(fold(part))).find(Boolean);
  return (code as CountryCode | undefined) ?? null;
}

/** The country's English name, or "" when `text` names none. */
export function countryName(text: string): string {
  const code = findCountry(text);
  return code ? NAMES[code][0] : '';
}

/** The country in every language. */
export function countryNames(code: string): LocalizedString {
  const [en = '', fr = '', portuguese = ''] = NAMES[code] ?? [];
  return { en, fr, 'pt-br': portuguese };
}
