import { describe, expect, it } from 'vitest';
import { checkPhone } from './contactChecks';
import {
  exampleNumber,
  joinPhone,
  phoneCountries,
  readPhone,
  splitCallingCode,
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

  it('takes the calling code out of a number, also of a wrong one', () => {
    expect(splitCallingCode('+55 06 72 43 46 11')).toEqual({
      country: 'BR',
      number: '06 72 43 46 11',
    });
    expect(splitCallingCode(' + 33 (0)6 12 34 56 78')).toEqual({
      country: 'FR',
      number: '(0)6 12 34 56 78',
    });
    expect(splitCallingCode('+351-912-345-678')).toEqual({ country: 'PT', number: '912-345-678' });
    expect(splitCallingCode('+44')).toEqual({ country: 'GB', number: '' });
    for (const text of ['', '+', '+3', '+0 612', '0612345678', '06 +33', 'call me']) {
      expect(splitCallingCode(text), text).toBeNull();
    }
    expect(readPhone('+55 06 72 43 46 11')).toEqual({ country: 'BR', number: '06 72 43 46 11' });
  });

  it('tells countries that share a code apart, and starts with the largest', () => {
    expect(splitCallingCode('+1 415 555 2671')?.country).toBe('US');
    expect(splitCallingCode('+1 613 555 0123')?.country).toBe('CA');
    const countries = phoneCountries();
    const mainCountries = new Set<string>();
    for (const { value, detail = '' } of countries) {
      const country = splitCallingCode(detail)?.country ?? '';
      expect(countries).toContainEqual(expect.objectContaining({ value: country, detail }));
      if (country !== value) {
        mainCountries.add(country);
      }
    }
    expect([...mainCountries].sort()).toEqual(
      ['AU', 'CW', 'FI', 'GB', 'GP', 'IT', 'MA', 'NO', 'RE', 'RU', 'SH', 'US'],
    );
  });

  it('never drops what was typed', () => {
    expect(joinPhone({ country: '', number: '0612345678' })).toBe('0612345678');
    const wrong = joinPhone({ country: 'GB', number: '020 7946 000' });
    expect(wrong).not.toBe('');
    expect(checkPhone(wrong).error).toMatch(/does not exist/);
    expect(joinPhone({ country: 'FR', number: ' ' })).toBe('');
  });
});
