import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type StudioApiClient } from '../api/client';
import type { Digest, DigestProgress, FoundJob } from '../api/digestTypes';
import { newJobsIn } from '../components/digest/digestMeta';
import { announce } from '../utils/announce';
import { countOf } from '../utils/countOf';
import { today } from '../utils/days';
import { errorMessage } from '../utils/errorMessage';

/** A look for jobs from this window, or why the last one did not get to its end. */
export interface JobLook {
  isRunning: boolean;
  /** It started because this is the first opening of a day. */
  isAutomatic: boolean;
  progress: DigestProgress | null;
  error: string;
}

const NO_LOOK: JobLook = { isRunning: false, isAutomatic: false, progress: null, error: '' };
const ENDED_EARLY = 'The look for jobs ended too early. What was found so far is kept.';
/** How often to ask how far a look is that another window started. */
const ASK_AGAIN_MS = 3000;

/** Whether the first opening of a day looks for jobs. The very first time, a person starts it. */
const startsByItself = ({ look }: Digest): boolean =>
  look.is_due && look.starts_by_itself && look.state !== 'never';

/**
 * The Job Digest and its look for new jobs, which goes on when the view is left. The service
 * stores what it found list by list, and none twice, so stopping at any moment only means
 * going on another time.
 */
export function useJobDigest(api: StudioApiClient, isOpen: boolean) {
  const [digest, setDigest] = useState<Digest | null>(null);
  const [loadError, setLoadError] = useState('');
  const [look, setLook] = useState(NO_LOOK);
  const controller = useRef<AbortController | null>(null);
  // A digest that was asked for before a change must not take the change back.
  const changes = useRef(0);
  const openedOn = useRef('');

  const load = useCallback(
    async (signal?: AbortSignal): Promise<Digest | null> => {
      const before = changes.current;
      try {
        const loaded = await api.fetchDigest(signal);
        if (signal?.aborted) {
          return null;
        }
        setLoadError('');
        if (changes.current === before) {
          setDigest(loaded);
        }
        return loaded;
      } catch (err) {
        if (!signal?.aborted) {
          setLoadError(errorMessage(err, 'Your Job Digest could not be loaded.'));
        }
        return null;
      }
    },
    [api],
  );

  /** Shows the digest as the service has just stored it. */
  const replace = useCallback((next: Digest) => {
    changes.current += 1;
    setDigest(next);
  }, []);

  const replaceJob = useCallback((id: string, change: Partial<FoundJob>) => {
    changes.current += 1;
    setDigest(
      (shown) =>
        shown && {
          ...shown,
          jobs: shown.jobs.map((job) => (job.id === id ? { ...job, ...change } : job)),
        },
    );
  }, []);

  /** Shows the jobs that a look has stored so far. */
  const showStored = useCallback(
    async (signal: AbortSignal) => {
      const before = changes.current;
      try {
        const loaded = await api.fetchDigest(signal);
        if (!signal.aborted && changes.current === before) {
          setDigest((shown) => ({ ...loaded, look: shown?.look ?? loaded.look }));
        }
      } catch {
        // The end of the look shows them anyway.
      }
    },
    [api],
  );

  const start = useCallback(
    async (goesOn: boolean, isAutomatic = false) => {
      if (controller.current) {
        return;
      }
      const own = new AbortController();
      controller.current = own;
      setLook({ ...NO_LOOK, isRunning: true, isAutomatic });
      let isDone = false;
      let error = '';
      let phase: DigestProgress['phase'] = 'lists';
      try {
        await api.streamJobLook(
          goesOn,
          (event) => {
            if (event.event === 'progress') {
              setLook((now) => ({ ...now, progress: event.data }));
              if (event.data.phase !== phase) {
                // What the lists had is stored by now, so nobody has to wait for the texts.
                phase = event.data.phase;
                void showStored(own.signal);
              }
            } else if (event.event === 'done') {
              isDone = true;
              replace(event.data.digest);
              const count = countOf(newJobsIn(event.data.digest), 'new job');
              announce(`The look for jobs is done: ${count} today.`);
            } else if (event.event === 'error') {
              error = event.data.message;
            }
          },
          own.signal,
        );
        error ||= isDone ? '' : ENDED_EARLY;
      } catch (err) {
        // An answer that breaks off says nothing that helps a person.
        error = err instanceof ApiError ? err.message : ENDED_EARLY;
      }
      if (own.signal.aborted) {
        error = '';
        announce('The look for jobs was stopped. What was found so far is kept.');
      }
      controller.current = null;
      // Whatever is still being asked for is older than what comes now.
      own.abort();
      setLook({ ...NO_LOOK, error });
      if (!isDone) {
        await load();
      }
    },
    [api, load, replace, showStored],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  const open = useCallback(
    async (signal: AbortSignal) => {
      openedOn.current = today();
      const loaded = await load(signal);
      if (loaded && startsByItself(loaded)) {
        void start(false, true);
      }
    },
    [load, start],
  );

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const opening = new AbortController();
    void open(opening.signal);
    // The window can stay open for days, and a new day allows new looks.
    const comeBack = () => {
      if (openedOn.current !== today()) {
        void open(opening.signal);
      }
    };
    window.addEventListener('focus', comeBack);
    return () => {
      opening.abort();
      window.removeEventListener('focus', comeBack);
    };
  }, [isOpen, open]);

  /** A look that this window did not start, or one that is just ending. */
  const isElsewhere = !look.isRunning && digest?.look.state === 'running';
  useEffect(() => {
    if (!isOpen || !isElsewhere) {
      return undefined;
    }
    const asking = new AbortController();
    const timer = setInterval(() => void load(asking.signal), ASK_AGAIN_MS);
    return () => {
      clearInterval(timer);
      asking.abort();
    };
  }, [isOpen, isElsewhere, load]);

  return { digest, loadError, look, isElsewhere, load, start, stop, replace, replaceJob };
}

export type JobDigest = ReturnType<typeof useJobDigest>;
