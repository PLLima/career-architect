import { PROFILE_LOCALES, type ProfileLocale } from '../api/profileTypes';
import { loadStoredObject, saveStoredRecord } from './storedRecord';

const STORAGE_KEY = 'career-architect:unsaved-readme:v1';

/** The profile README as it was edited by hand, until it is published or discarded. */
export interface ReadmeDraft {
  text: string;
  locale: ProfileLocale;
}

export function loadReadmeDraft(): ReadmeDraft | null {
  const { text, locale } = loadStoredObject(STORAGE_KEY);
  const known = PROFILE_LOCALES.find((code) => code === locale);
  return typeof text === 'string' && known ? { text, locale: known } : null;
}

export const saveReadmeDraft = (draft: ReadmeDraft | null): void =>
  saveStoredRecord(STORAGE_KEY, draft);
