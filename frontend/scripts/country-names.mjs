/**
 * Prints how the countries are called in other languages, as `scripts/build_places.py` reads
 * it. The names are from the Unicode CLDR, which comes with Node.
 *
 *   node frontend/scripts/country-names.mjs > FOLDER/countryNames.json
 */
const LANGUAGES = [
  'ar', 'bg', 'ca', 'cs', 'da', 'de', 'el', 'es', 'et', 'fa', 'fi', 'he', 'hr', 'hu', 'id', 'it',
  'ja', 'ko', 'lt', 'lv', 'ms', 'nb', 'nl', 'pl', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv', 'th', 'tr',
  'uk', 'zh', 'zh-Hant',
];
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

const names = LANGUAGES.map((language) => new Intl.DisplayNames([language], { type: 'region', fallback: 'none' }));
const countries = {};
for (const first of LETTERS) {
  for (const second of LETTERS) {
    const known = names.map((name) => name.of(first + second)).filter(Boolean);
    if (known.length > 0) countries[first + second] = [...new Set(known)];
  }
}
console.log(JSON.stringify(countries));
