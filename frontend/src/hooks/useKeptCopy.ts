import { useLayoutEffect, useRef } from 'react';
import { saveStoredRecord } from '../utils/storedRecord';

/** Long enough to skip most keystrokes, short enough to lose next to nothing. */
export const KEEP_DELAY_MS = 300;

/**
 * Keeps a copy of `value` on this computer a moment after each change, so that unsaved
 * work survives a crash, a killed app or a power cut. `null` removes the copy.
 */
export function useKeptCopy(key: string, value: object | null): void {
  const isFirst = useRef(true);
  // Before the change is shown: whatever a person sees is what a closing app keeps.
  useLayoutEffect(() => {
    if (isFirst.current) {
      // The value the app started with is the kept one.
      isFirst.current = false;
      return undefined;
    }
    const keep = () => {
      forget();
      saveStoredRecord(key, value);
    };
    const timer = setTimeout(keep, KEEP_DELAY_MS);
    const forget = () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', keep);
    };
    window.addEventListener('pagehide', keep);
    return forget;
  }, [key, value]);
}
