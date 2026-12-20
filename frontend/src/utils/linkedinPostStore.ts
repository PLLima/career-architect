import type { ProfileLocale } from '../api/profileTypes';
import type { PostContent } from './linkedinPosts';
import { loadStoredRecord, saveStoredRecord } from './storedRecord';

/** One entry's post in progress; what is left out follows the Career Database. */
export interface SavedPost {
  /** Written by the model. */
  content?: PostContent;
  warnings?: string[];
  /** The user's own version of the whole text. */
  edit?: string;
  locales?: ProfileLocale[];
  /** One link per line. */
  links?: string;
  notes?: string;
}

export type SavedPosts = Readonly<Record<string, SavedPost>>;

const STORAGE_KEY = 'career-architect:linkedin-posts:v1';

const isSavedPost = (value: unknown): value is SavedPost =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const loadSavedPosts = (): SavedPosts => loadStoredRecord(STORAGE_KEY, isSavedPost);
export const saveSavedPosts = (posts: SavedPosts): void => saveStoredRecord(STORAGE_KEY, posts);
