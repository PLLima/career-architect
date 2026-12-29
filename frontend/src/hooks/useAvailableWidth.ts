import { type RefObject, useLayoutEffect, useState } from 'react';

const RESIZE_SETTLE_MS = 150;

/**
 * The width that something can take in a scrolling pane without being cut, at most `widest`,
 * kept up to date (once the resizing stops) as the window changes; null when unknown.
 */
export function useAvailableWidth(
  paneRef: RefObject<HTMLElement | null>,
  widest: number,
): number | null {
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane) {
      return;
    }
    const measure = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(pane);
      const inside = pane.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0);
      setWidth(inside > 0 ? Math.min(inside, widest) : null);
    };
    measure();
    if (typeof ResizeObserver !== 'function') {
      return;
    }
    let settled = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(settled);
      settled = window.setTimeout(measure, RESIZE_SETTLE_MS);
    });
    observer.observe(pane);
    return () => {
      window.clearTimeout(settled);
      observer.disconnect();
    };
  }, [paneRef, widest]);

  return width;
}
