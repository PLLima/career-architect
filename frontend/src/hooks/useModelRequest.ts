import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../utils/errorMessage';
import { parseStudioError } from '../utils/errorDisplay';

/**
 * One model request at a time: which item it is for, its readable error, and
 * a way to stop it. A request is also stopped when the view closes.
 */
export function useModelRequest(fallbackError: string) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(
    async <T>(key: string, request: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
      const controller = new AbortController();
      abortRef.current = controller;
      setBusyKey(key);
      setError('');
      try {
        return await request(controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) {
          const { title, summary } = parseStudioError(errorMessage(err, fallbackError));
          setError(`${title}: ${summary}`);
        }
        return null;
      } finally {
        setBusyKey(null);
      }
    },
    [fallbackError],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return { busyKey, error, run, stop };
}
