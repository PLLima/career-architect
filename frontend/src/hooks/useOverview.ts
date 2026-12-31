import { useEffect, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { Overview } from '../api/profileTypes';

/**
 * What the Main Menu says at a glance, asked again each time it is shown. Until it is there, the
 * numbers of the last time stay. Without an answer there are none: the menu works without them,
 * and old numbers would say that something is still to do.
 */
export function useOverview(api: StudioApiClient, isShown: boolean): Overview | null {
  const [overview, setOverview] = useState<Overview | null>(null);
  useEffect(() => {
    if (!isShown) {
      return undefined;
    }
    const controller = new AbortController();
    const show = (next: Overview | null) => {
      if (!controller.signal.aborted) {
        setOverview(next);
      }
    };
    api.fetchOverview(controller.signal).then(show, () => show(null));
    return () => controller.abort();
  }, [api, isShown]);
  return overview;
}
