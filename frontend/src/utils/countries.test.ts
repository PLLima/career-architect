import { describe, expect, it } from 'vitest';
import { PROFILE_LOCALES } from '../api/profileTypes';
import { countryName, countryNames, countryOptions, findCountry } from './countries';

describe('countries', () => {
  it('understands every name of every country', () => {
    const countries = countryOptions('en');
    expect(countries.length).toBeGreaterThan(200);
    for (const { value: code, label, keywords = [] } of countries) {
      for (const name of [code, label, ...keywords]) {
        expect(findCountry(name), name).toBe(code);
      }
    }
  });

  it('lists the countries in the language that is shown, in its order', () => {
    for (const locale of PROFILE_LOCALES) {
      const countries = countryOptions(locale);
      const names = countries.map(({ label }) => label);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, locale)));
      const germany = countries.find(({ value }) => value === 'DE');
      expect(germany).toMatchObject({ label: countryNames('DE')[locale], lang: locale });
    }
    // É is next to E, not after Z.
    const french = countryOptions('fr').map(({ label }) => label);
    expect(french.indexOf('Égypte')).toBeLessThan(french.indexOf('France'));
  });

  it('writes a country in one way, however it is given', () => {
    for (const [text, name] of [
      ['uk', 'United Kingdom'],
      ['U.S.A.', 'United States'],
      ['BRESIL', 'Brazil'],
      ['Paris, France', 'France'],
      ['France (Remote)', 'France'],
      ["Cote d'Ivoire", 'Ivory Coast'],
      ['Remote', ''],
      ['', ''],
    ]) {
      expect(countryName(text), text).toBe(name);
    }
    expect(countryNames('BR')).toEqual({ en: 'Brazil', fr: 'Brésil', 'pt-br': 'Brasil' });
    expect(countryNames('')).toEqual({ en: '', fr: '', 'pt-br': '' });
  });
});
