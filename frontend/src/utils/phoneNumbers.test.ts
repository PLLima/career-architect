import { describe, expect, it } from 'vitest';
import { checkPhone } from './contactChecks';
import {
  countryOf,
  exampleNumber,
  joinPhone,
  phoneCountries,
  readPhone,
} from './phoneNumbers';

describe('phone numbers', () => {
  it('lists every country once, by name, with its calling code', () => {
    const countries = phoneCountries();
    expect(countries.length).toBeGreaterThan(200);
    expect(new Set(countries.map(({ value }) => value)).size).toBe(countries.length);
    expect(countries).toContainEqual({ value: 'BR', label: 'Brazil', detail: '+55' });
    const names = countries.map(({ label }) => label);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('gives an example that is right in every country', () => {
    for (const { value: country } of phoneCountries()) {
      const example = exampleNumber(country);
      if (example) {
        expect(checkPhone(joinPhone({ country, number: example })).error, country).toBeUndefined();
      }
    }
    expect(exampleNumber('FR')).toBe('06 12 34 56 78');
    expect(exampleNumber('')).toBe('');
  });

  it('reads a stored number and gives the same one back', () => {
    for (const stored of ['+33 6 12 34 56 78', '+55 51 99999 1234', '+44 20 7946 0000']) {
      expect(joinPhone(readPhone(stored))).toBe(stored);
    }
    expect(readPhone('+55 51 99999 1234')).toEqual({ country: 'BR', number: '(51) 99999-1234' });
    expect(readPhone('')).toEqual({ country: '', number: '' });
    expect(readPhone('555 0100')).toEqual({ country: '', number: '555 0100' });
  });

  it('tells countries that share a code apart', () => {
    expect(countryOf('+1 415 555 2671')).toBe('US');
    expect(countryOf('+1 613 555 0123')).toBe('CA');
    expect(countryOf('0612345678')).toBe('');
  });

  it('never drops what was typed', () => {
    expect(joinPhone({ country: '', number: '0612345678' })).toBe('0612345678');
    const wrong = joinPhone({ country: 'GB', number: '020 7946 000' });
    expect(wrong).not.toBe('');
    expect(checkPhone(wrong).error).toMatch(/does not exist/);
    expect(joinPhone({ country: 'FR', number: ' ' })).toBe('');
  });
});
