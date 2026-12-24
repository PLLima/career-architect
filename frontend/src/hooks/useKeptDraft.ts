import { useMemo, useState } from 'react';
import { isRecord, loadStoredObject, saveStoredRecord } from '../utils/storedRecord';
import { useKeptCopy } from './useKeptCopy';

/** Whether `stored` can be shown in a form that expects something like `usual`. */
function fits(stored: unknown, usual: unknown): boolean {
  if (isRecord(usual)) {
    return isRecord(stored) && Object.entries(usual).every(([key, value]) => fits(stored[key], value));
  }
  if (Array.isArray(usual)) {
    return (
      Array.isArray(stored) &&
      stored.every(
        (item) =>
          typeof item === 'string' ||
          (isRecord(item) && Object.values(item).every((value) => typeof value === 'string')),
      )
    );
  }
  return typeof stored === 'string' || (stored === null && typeof usual !== 'string');
}

/** The form somebody had not saved when the app ended: what it is about. */
export function keptDraftOf(key: string): { kind: string; id: string } | null {
  const { kind, id } = loadStoredObject(key);
  return typeof kind === 'string' && typeof id === 'string' ? { kind, id } : null;
}

/**
 * The values of a form of texts, choices and lists. Until they are saved or dropped, a copy
 * stays on this computer and comes back when the same form opens again.
 */
export function useKeptDraft<T extends object>(key: string, kind: string, id: string, usual: T) {
  const [initial] = useState(usual);
  const [restored] = useState<T | null>(() => {
    const stored = loadStoredObject(key);
    const { draft } = stored;
    return stored.kind === kind &&
      stored.id === id &&
      isRecord(draft) &&
      Object.entries(initial).every(([name, value]) => fits(draft[name], value))
      ? (draft as T)
      : null;
  });
  const [draft, setDraft] = useState<T>(restored ?? initial);
  const isChanged = JSON.stringify(draft) !== JSON.stringify(initial);
  useKeptCopy(
    key,
    useMemo(() => (isChanged ? { kind, id, draft } : null), [isChanged, kind, id, draft]),
  );
  return {
    draft,
    /**
     * Changes some of the values. Leaving a field can change it in the same moment as another
     * one, so a change to a list is a function of the values as they are then.
     */
    edit: (patch: Partial<T> | ((now: T) => Partial<T>)) =>
      setDraft((now) => ({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) })),
    isChanged,
    isRestored: restored !== null,
    /** For when it is saved or dropped. */
    forget: () => saveStoredRecord(key, null),
  };
}
