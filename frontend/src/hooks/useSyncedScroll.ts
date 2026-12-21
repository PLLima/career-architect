import { type UIEvent, useCallback, useRef } from 'react';

/** Marks an element that scrolls together with the others of its group. */
export const SYNCED_SCROLL = { 'data-synced-scroll': '' } as const;

/** How far an element is scrolled down, from 0 (top) to 1 (end). */
function scrolledShare(element: Element): number {
  const range = element.scrollHeight - element.clientHeight;
  return range > 0 ? element.scrollTop / range : 0;
}

/**
 * Scrolls every `SYNCED_SCROLL` element of a group together, each to the same
 * share of its own length, so that two texts of different lengths start and end
 * together. Put the returned handler on the group, as `onScrollCapture`.
 */
export function useSyncedScroll(): (event: UIEvent<HTMLElement>) => void {
  // Where this hook left an element: its scroll event is not the user's.
  const placed = useRef(new WeakMap<Element, number>());

  return useCallback((event) => {
    const panes = [...event.currentTarget.querySelectorAll('[data-synced-scroll]')];
    const source = event.target as Element;
    if (!panes.includes(source) || placed.current.get(source) === source.scrollTop) return;
    placed.current.delete(source);
    const share = scrolledShare(source);
    for (const pane of panes) {
      if (pane === source) continue;
      pane.scrollTop = share * (pane.scrollHeight - pane.clientHeight);
      placed.current.set(pane, pane.scrollTop);
    }
  }, []);
}
