import { keepAttachments } from './keptAttachments';
import { localIsoTime } from './localTime';
import { loadStoredObject, loadStoredRecord, saveStoredRecord } from './storedRecord';
import { APPLICATION_DRAFT_KEY, UNSAVED_DOCUMENTS_KEY } from './workKeys';

/** How long documents and job postings that nobody saved stay after their last change. */
export const KEPT_DAYS = 60;
export const LAST_CHANGES_KEY = 'career-architect:last-changes:v1';

const DAY_MS = 24 * 60 * 60 * 1000;
const COUNTED_KEYS = [UNSAVED_DOCUMENTS_KEY, APPLICATION_DRAFT_KEY];
/** The forms of an application that hold a job posting nobody used yet. */
const POSTING_FORMS: unknown[] = ['new', 'posting'];

/**
 * Whether the work under `key` goes by itself. Everything else that is kept, such as a changed
 * status of an application, stays until somebody saves or drops it.
 */
const goesByItself = (key: string): boolean =>
  key === UNSAVED_DOCUMENTS_KEY ||
  (key === APPLICATION_DRAFT_KEY && POSTING_FORMS.includes(loadStoredObject(key).kind));

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

const lastChanges = () => loadStoredRecord(LAST_CHANGES_KEY, isTime);

/** Remembers that the work under `key` was changed now. */
export function noteChange(key: string, now = new Date()): void {
  if (COUNTED_KEYS.includes(key)) {
    saveStoredRecord(LAST_CHANGES_KEY, {
      ...lastChanges(),
      [key]: localIsoTime(now),
    });
  }
}

/** Keeps unfinished work, and when it changed. Opening it again is no change. */
export function saveWork(key: string, work: object | null): void {
  if (work && JSON.stringify(work) !== JSON.stringify(loadStoredObject(key))) {
    // First, so that no work ever has the day of an older one.
    noteChange(key);
  }
  saveStoredRecord(key, work);
}

/** When the work under `key` goes, unless it is changed; nothing when it stays. */
export function goesOn(key: string): Date | null {
  const changed = goesByItself(key) ? lastChanges()[key] : undefined;
  return changed ? new Date(Date.parse(changed) + KEPT_DAYS * DAY_MS) : null;
}

/**
 * Removes the documents and the forms of a job posting that nobody saved and nobody changed for a
 * long time. It runs once, before the app shows what is back. Work without a day, which an
 * earlier version kept, or with one in the future, begins to count today.
 */
export function forgetOldWork(now = new Date()): void {
  for (const key of COUNTED_KEYS.filter(goesByItself)) {
    const last = goesOn(key);
    const left = last ? last.getTime() - now.getTime() : null;
    if (left === null || left > (KEPT_DAYS + 1) * DAY_MS) {
      noteChange(key, now);
    } else if (left <= 0) {
      if (key === UNSAVED_DOCUMENTS_KEY) {
        void keepAttachments('studio', []);
      }
      saveStoredRecord(key, null);
    }
  }
}
