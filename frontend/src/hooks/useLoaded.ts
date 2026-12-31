import { useEffect, useState } from 'react';
import { errorMessage } from '../utils/errorMessage';

/** What `load` gives, or why it gives nothing. Leaving ends the request. */
export function useLoaded<T>(load: (signal: AbortSignal) => Promise<T>, failure: string) {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const show = (next: typeof state) => {
      if (!controller.signal.aborted) {
        setState(next);
      }
    };
    load(controller.signal).then(
      (value) => show({ value }),
      (err: unknown) => show({ error: errorMessage(err, failure) }),
    );
    return () => controller.abort();
  }, [load, failure, attempt]);

  return {
    ...state,
    retry: () => {
      setState({});
      setAttempt((times) => times + 1);
    },
  };
}

export type Loaded<T> = ReturnType<typeof useLoaded<T>>;
