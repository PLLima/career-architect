import { type RefObject, useEffect, useRef } from 'react';

/**
 * When something that had the focus is gone, such as **Stop** at the end of a run, the
 * keyboard goes on at `target` instead of at the start of the page.
 */
export function useFocusWhenGone(isShown: boolean, target: RefObject<HTMLElement | null>): void {
  const wasShown = useRef(isShown);
  useEffect(() => {
    if (wasShown.current && !isShown && document.activeElement === document.body) {
      target.current?.focus({ preventScroll: true });
    }
    wasShown.current = isShown;
  }, [isShown, target]);
}
