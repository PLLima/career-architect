import { loadStoredRecord, saveStoredRecord } from './storedRecord';

/**
 * What was last copied from each LinkedIn field, kept on this computer, so
 * the export can flag fields that changed since and show the difference.
 */
export type CopiedSnapshot = Readonly<Record<string, string>>;

export type CopyStatus = 'new' | 'changed' | 'copied';

const STORAGE_KEY = 'career-architect:linkedin-copied:v1';

/** Key of one field in one language. */
export const snapshotKey = (locale: string, blockId: string, fieldKey: string) =>
  `${locale}:${blockId}:${fieldKey}`;

const isText = (value: unknown): value is string => typeof value === 'string';

/** The stored snapshot (empty when missing or unreadable). */
export const loadCopiedSnapshot = (): CopiedSnapshot => loadStoredRecord(STORAGE_KEY, isText);

/** The snapshot with `text` remembered for `key`, saved when storage allows it. */
export function rememberCopied(snapshot: CopiedSnapshot, key: string, text: string): CopiedSnapshot {
  const next = { ...snapshot, [key]: text };
  saveStoredRecord(STORAGE_KEY, next);
  return next;
}

/** Whether `text` was never copied, changed since its last copy, or is what was copied. */
export function copyStatus(snapshot: CopiedSnapshot, key: string, text: string): CopyStatus {
  const previous = snapshot[key];
  if (previous === undefined) {
    return 'new';
  }
  return previous === text ? 'copied' : 'changed';
}
