type RecordStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const localStore = (): RecordStorage | null =>
  typeof window === 'undefined' ? null : window.localStorage;

export const sessionStore = (): RecordStorage | null =>
  typeof window === 'undefined' ? null : window.sessionStorage;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What was kept on this computer under `key`: an object, {} when missing or unreadable. */
export function loadStoredObject(
  key: string,
  storage: RecordStorage | null = localStore(),
): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** A record kept on this computer: its valid values, or {} when missing or unreadable. */
export function loadStoredRecord<T>(
  key: string,
  isValue: (value: unknown) => value is T,
  storage: RecordStorage | null = localStore(),
): Readonly<Record<string, T>> {
  return Object.fromEntries(
    Object.entries(loadStoredObject(key, storage)).filter(
      (entry): entry is [string, T] => isValue(entry[1]),
    ),
  );
}

/**
 * Keeps `record`, or removes it when there is `null` to keep; when storage is full or
 * disabled it lasts for this session only.
 */
export function saveStoredRecord(
  key: string,
  record: object | null,
  storage: RecordStorage | null = localStore(),
): void {
  try {
    if (record === null) {
      storage?.removeItem(key);
    } else {
      storage?.setItem(key, JSON.stringify(record));
    }
  } catch {
    // Nothing else depends on the saved copy.
  }
}
