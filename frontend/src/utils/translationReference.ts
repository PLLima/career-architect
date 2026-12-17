/**
 * Pick which language to show as a read-only translation reference under a
 * multilingual field (LinkedIn-style), so entries can be translated without
 * switching locale tabs back and forth.
 */
import { PROFILE_LOCALES, type ProfileLocale } from '../api/profileTypes';

/** Normalize a stored `metadata.defaultLanguage` value to a supported locale. */
export function resolveProfileLocale(raw: string | null | undefined): ProfileLocale {
  const normalized = (raw ?? '').trim().toLowerCase().replace('_', '-');
  if (normalized === 'pt' || normalized === 'pt-br') {
    return 'pt-br';
  }
  return (PROFILE_LOCALES as readonly string[]).includes(normalized)
    ? (normalized as ProfileLocale)
    : 'en';
}

/**
 * Return the locale whose text should be shown under the field being edited:
 * - editing another language: the default language, or the first other
 *   language with content when the default one is still empty;
 * - editing the default language: only while it is empty, the first other
 *   language with content (translating *into* the default language).
 * Returns `null` when there is nothing useful to show.
 */
export function pickReferenceLocale<T>(
  value: Partial<Record<ProfileLocale, T>>,
  activeLocale: ProfileLocale,
  defaultLocale: ProfileLocale,
  hasContent: (entry: T | undefined) => boolean,
): ProfileLocale | null {
  if (activeLocale === defaultLocale && hasContent(value[defaultLocale])) {
    return null;
  }
  const candidates = [defaultLocale, ...PROFILE_LOCALES].filter(
    (loc, index, all) => loc !== activeLocale && all.indexOf(loc) === index,
  );
  return candidates.find((loc) => hasContent(value[loc])) ?? null;
}

export const hasText = (entry: string | undefined): boolean => Boolean(entry?.trim());

export const hasBullets = (entry: string[] | undefined): boolean =>
  Boolean(entry?.some((line) => line.trim()));
