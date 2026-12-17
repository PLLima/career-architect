/**
 * What was last copied from each LinkedIn field, kept on this computer, so
 * the export can flag fields that changed since and show the difference.
 */
export type CopiedSnapshot = Readonly<Record<string, string>>;

export type CopyStatus = 'new' | 'changed' | 'copied';

const STORAGE_KEY = 'career-architect:linkedin-copied:v1';

type SnapshotStorage = Pick<Storage, 'getItem' | 'setItem'>;

const defaultStorage = (): SnapshotStorage | null =>
  typeof window === 'undefined' ? null : window.localStorage;

/** Key of one field in one language. */
export const snapshotKey = (locale: string, blockId: string, fieldKey: string) =>
  `${locale}:${blockId}:${fieldKey}`;

/** The stored snapshot (empty when missing or unreadable). */
export function loadCopiedSnapshot(storage = defaultStorage()): CopiedSnapshot {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    return {};
  }
}

/** The snapshot with `text` remembered for `key`, saved when storage allows it. */
export function rememberCopied(
  snapshot: CopiedSnapshot,
  key: string,
  text: string,
  storage = defaultStorage(),
): CopiedSnapshot {
  const next = { ...snapshot, [key]: text };
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or disabled: the snapshot still lasts for this session.
  }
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
