import { useEffect, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { EarlierResume } from '../api/types';

export interface EarlierResumeState {
  status: 'loading' | 'ready' | 'failed';
  /** The last resume saved, or `null` when there is none to keep entries of. */
  resume: EarlierResume | null;
}

const LOADING: EarlierResumeState = { status: 'loading', resume: null };

/**
 * The entries that the next Generalist Online Resume can keep. They are read again whenever
 * `wanted` turns true, because the Career Database may have changed in another view, and
 * after each run or save, once the app is no longer busy.
 */
export function useEarlierResume(
  api: StudioApiClient,
  wanted: boolean,
  isBusy: boolean,
): EarlierResumeState {
  const [state, setState] = useState(LOADING);

  useEffect(() => {
    if (!wanted) {
      setState(LOADING);
      return;
    }
    if (isBusy) {
      return;
    }
    const controller = new AbortController();
    api.fetchEarlierResume(controller.signal).then(
      (answer) => {
        if (!controller.signal.aborted) {
          setState({ status: 'ready', resume: answer.entries.length > 0 ? answer : null });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setState({ status: 'failed', resume: null });
        }
      },
    );
    return () => controller.abort();
  }, [api, wanted, isBusy]);

  return state;
}
