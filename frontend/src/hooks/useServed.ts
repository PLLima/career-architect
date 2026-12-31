import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../utils/errorMessage';

/**
 * What the service keeps, for a view that shows it and changes it. `replace` shows the answer to
 * a change, which an answer that was asked for before never takes back. Leaving ends a request.
 * Without `fetch` nothing is asked for, and what was there stays.
 */
export function useServed<T>(fetch: ((signal: AbortSignal) => Promise<T>) | null, failure: string) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const changes = useRef(0);
  const asking = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    asking.current?.abort();
    if (!fetch) {
      return;
    }
    const own = new AbortController();
    asking.current = own;
    const before = changes.current;
    try {
      const loaded = await fetch(own.signal);
      if (!own.signal.aborted) {
        setError('');
        if (changes.current === before) {
          setValue(loaded);
        }
      }
    } catch (err) {
      if (!own.signal.aborted) {
        setError(errorMessage(err, failure));
      }
    }
  }, [fetch, failure]);

  useEffect(() => {
    void load();
    return () => asking.current?.abort();
  }, [load]);

  const replace = useCallback((next: T) => {
    changes.current += 1;
    setError('');
    setValue(next);
  }, []);

  return { value, error, load, replace };
}
