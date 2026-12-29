import { useLayoutEffect, useMemo, useState } from 'react';
import { isRecord, loadStoredObject } from '../utils/storedRecord';
import { saveWork } from '../utils/workAge';

type Values = Record<string, unknown>;

/** What differs from `before`, down to the single value; `null` when nothing does. */
function changesOf(now: Values, before: Values): Values | null {
  const changes = Object.entries(now).flatMap(([name, value]) => {
    const old = before[name];
    if (JSON.stringify(value) === JSON.stringify(old)) {
      return [];
    }
    return [[name, isRecord(value) && isRecord(old) ? (changesOf(value, old) ?? value) : value]];
  });
  return changes.length > 0 ? (Object.fromEntries(changes) as Values) : null;
}

const withChanges = (before: Values, changes: Values): Values => ({
  ...before,
  ...Object.fromEntries(
    Object.entries(changes).map(([name, value]) => {
      const old = before[name];
      return [name, isRecord(value) && isRecord(old) ? withChanges(old, value) : value];
    }),
  ),
});

/** Whether `stored` can be shown in a form that expects something like `usual`. */
function fits(stored: unknown, usual: unknown): boolean {
  if (isRecord(usual)) {
    return (
      isRecord(stored) && Object.entries(stored).every(([name, value]) => fits(value, usual[name]))
    );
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
  return typeof usual === 'string'
    ? typeof stored === 'string'
    : stored === null || ['string', 'number', 'boolean'].includes(typeof stored);
}

/** The form somebody had not saved when the app ended: what it is about. */
export function keptDraftOf(key: string): { kind: string; id: string } | null {
  const { kind, id } = loadStoredObject(key);
  return typeof kind === 'string' && typeof id === 'string' ? { kind, id } : null;
}

export const forgetDraft = (key: string): void => saveWork(key, null);

interface KeptDraftOptions<T> {
  /** Where the copy is kept; `null` keeps none. */
  key: string | null;
  /** What the form is about: only the same form gets its values back. */
  kind: string;
  id: string;
  /** What is saved now, which the form starts with. */
  usual: T;
  /** What it starts with instead, when that is not saved yet. */
  start?: T;
  /** The form copes with any value, so whatever was kept comes back. */
  takesAnything?: boolean;
}

/**
 * The values of a form. What was changed is kept on this computer with every change, until it
 * is saved or dropped, and comes back when the same form opens again. Only the single values
 * that were changed are kept, so that all others are as they were saved last, wherever that was.
 */
export function useKeptDraft<T extends object>({
  key,
  kind,
  id,
  usual,
  start,
  takesAnything = false,
}: KeptDraftOptions<T>) {
  const [initial] = useState(usual as Values);
  const [restored] = useState<T | null>(() => {
    const stored = key && !start ? loadStoredObject(key) : {};
    if (stored.kind !== kind || stored.id !== id || !isRecord(stored.draft)) {
      return null;
    }
    if (takesAnything) {
      return withChanges(initial, stored.draft) as T;
    }
    // An earlier version of the form can have had other fields: those are left out.
    const kept = Object.entries(stored.draft).filter(([name]) => name in initial);
    return kept.length > 0 && kept.every(([name, value]) => fits(value, initial[name]))
      ? (withChanges(initial, Object.fromEntries(kept)) as T)
      : null;
  });
  const [draft, setDraft] = useState<T>(start ?? restored ?? (initial as T));
  const changes = useMemo(() => changesOf(draft as Values, initial), [draft, initial]);

  // Before the change is shown: whatever a person sees is what a closing app keeps.
  useLayoutEffect(() => {
    if (key && changes) {
      saveWork(key, { kind, id, draft: changes });
    } else if (key) {
      const kept = keptDraftOf(key);
      if (kept?.kind === kind && kept.id === id) {
        forgetDraft(key);
      }
    }
  }, [key, kind, id, changes]);

  return {
    draft,
    /**
     * Changes some of the values. Leaving a field can change it in the same moment as another
     * one, so a change to a list is a function of the values as they are then.
     */
    edit: (patch: Partial<T> | ((now: T) => Partial<T>)) =>
      setDraft((now) => ({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) })),
    isChanged: changes !== null,
    isRestored: restored !== null,
    /** For when it is dropped. */
    forget: () => {
      if (key) {
        forgetDraft(key);
      }
    },
  };
}
