import { describe, expect, it } from 'vitest';
import { COUNTRY_OPTIONS, countryName, countryNames, findCountry } from './countries';

describe('countries', () => {
  it('understands every name of every country', () => {
    expect(COUNTRY_OPTIONS.length).toBeGreaterThan(200);
    for (const { value: code, label, keywords = [] } of COUNTRY_OPTIONS) {
      for (const name of [code, label, ...keywords]) {
        expect(findCountry(name), name).toBe(code);
      }
    }
    const names = COUNTRY_OPTIONS.map(({ label }) => label);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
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
