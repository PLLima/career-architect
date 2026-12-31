import { useEffect, useRef } from 'react';

/**
 * A button that removes an entry goes with it, so the keyboard goes on at the next one, and after
 * the last at the field that adds entries. The buttons carry `data-removes` with `kind`, so that
 * a list in a list has its own.
 */
export function useFocusAfterRemoval(entries: readonly unknown[], kind: string) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const removedAt = useRef<number | null>(null);
  useEffect(() => {
    if (removedAt.current !== null) {
      const buttons =
        boxRef.current?.querySelectorAll<HTMLElement>(`[data-removes="${kind}"]`) ?? [];
      const next = buttons[Math.min(removedAt.current, buttons.length - 1)];
      (next ?? boxRef.current?.querySelector<HTMLElement>('button, input'))?.focus();
      removedAt.current = null;
    }
  }, [entries, kind]);
  return {
    boxRef,
    /** To be called with the place of the entry in the list, before it goes. */
    noteRemoval: (index: number) => {
      removedAt.current = index;
    },
  };
}
