import { useCallback, useEffect, useRef, useState } from 'react';
import { announce } from '../utils/announce';

const FEEDBACK_MS = 2000;

/** Write `text`, with `html` next to it for apps that keep formatting. */
async function writeClipboard(text: string, html?: string): Promise<void> {
  if (html && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return;
    } catch {
      // Formatted copies are refused here: plain text still works.
    }
  }
  await navigator.clipboard.writeText(text);
}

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

  const copy = useCallback(async (key: string, text: string, html?: string): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    try {
      await writeClipboard(text, html);
      setCopiedKey(key);
      setFailedKey(null);
      announce('Copied');
      timerRef.current = setTimeout(() => setCopiedKey(null), FEEDBACK_MS);
      return true;
    } catch {
      setCopiedKey(null);
      setFailedKey(key);
      announce('Copy failed');
      return false;
    }
  }, []);

  return { copiedKey, failedKey, copy };
}
