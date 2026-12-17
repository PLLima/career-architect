import { useCallback, useEffect, useRef, useState } from 'react';

const FEEDBACK_MS = 2000;

/**
 * Copies text to the clipboard and remembers which item was copied for a
 * moment, so its button can say "Copied". `failedKey` names an item the
 * clipboard refused.
 */
export function useCopyFeedback() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const copy = useCallback(async (key: string, text: string): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setFailedKey(null);
      timerRef.current = setTimeout(() => setCopiedKey(null), FEEDBACK_MS);
      return true;
    } catch {
      setCopiedKey(null);
      setFailedKey(key);
      return false;
    }
  }, []);

  return { copiedKey, failedKey, copy };
}
