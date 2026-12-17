import { describe, expect, it } from 'vitest';
import {
  hasBullets,
  hasText,
  pickReferenceLocale,
  resolveProfileLocale,
} from './translationReference';

describe('resolveProfileLocale', () => {
  it('normalizes stored default languages and falls back to English', () => {
    expect(resolveProfileLocale('fr')).toBe('fr');
    expect(resolveProfileLocale(' FR ')).toBe('fr');
    expect(resolveProfileLocale('pt_BR')).toBe('pt-br');
    expect(resolveProfileLocale('pt')).toBe('pt-br');
    expect(resolveProfileLocale('de')).toBe('en');
    expect(resolveProfileLocale(undefined)).toBe('en');
    expect(resolveProfileLocale(null)).toBe('en');
  });
});

describe('pickReferenceLocale', () => {
  it('shows the default language while translating into another language', () => {
    expect(pickReferenceLocale({ en: 'Chess', fr: '' }, 'fr', 'en', hasText)).toBe('en');
    expect(pickReferenceLocale({ en: 'Chess', fr: 'Échecs' }, 'pt-br', 'en', hasText)).toBe('en');
    expect(pickReferenceLocale({ fr: 'Échecs', en: 'Chess' }, 'en', 'fr', hasText)).toBe('fr');
  });

  it('falls back to another filled language when the default one is empty', () => {
    expect(pickReferenceLocale({ en: ' ', fr: 'Échecs' }, 'pt-br', 'en', hasText)).toBe('fr');
    // Translating into the (empty) default language from the first filled one.
    expect(pickReferenceLocale({ en: '', 'pt-br': 'Xadrez' }, 'en', 'en', hasText)).toBe('pt-br');
  });

  it('shows nothing while writing the filled default language or when all are empty', () => {
    expect(pickReferenceLocale({ en: 'Chess', fr: 'Échecs' }, 'en', 'en', hasText)).toBeNull();
    expect(pickReferenceLocale({}, 'fr', 'en', hasText)).toBeNull();
    expect(pickReferenceLocale({ fr: 'Échecs' }, 'fr', 'en', hasText)).toBeNull();
  });

  it('treats bullet lists with only blank lines as empty', () => {
    expect(pickReferenceLocale({ en: ['', ' '], fr: ['Un'] }, 'pt-br', 'en', hasBullets)).toBe('fr');
    expect(hasBullets(undefined)).toBe(false);
    expect(hasBullets(['x'])).toBe(true);
  });
});
