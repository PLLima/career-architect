type RecordStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const localStore = (): RecordStorage | null =>
  typeof window === 'undefined' ? null : window.localStorage;

export const sessionStore = (): RecordStorage | null =>
  typeof window === 'undefined' ? null : window.sessionStorage;

/** A record kept on this computer: its valid values, or {} when missing or unreadable. */
export function loadStoredRecord<T>(
  key: string,
  isValue: (value: unknown) => value is T,
  storage: RecordStorage | null = localStore(),
): Readonly<Record<string, T>> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, T] => isValue(entry[1])),
    );
  } catch {
    return {};
  }
}

/** Keeps `record`; when storage is full or disabled it lasts for this session only. */
export function saveStoredRecord(
  key: string,
  record: Readonly<Record<string, unknown>>,
  storage: RecordStorage | null = localStore(),
): void {
  try {
    storage?.setItem(key, JSON.stringify(record));
  } catch {
    // Nothing else depends on the saved copy.
  }
}
