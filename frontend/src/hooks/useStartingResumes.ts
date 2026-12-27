import { useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { StartingResume } from '../api/types';

/** How long typing has to rest before the resumes are asked for in a new order. */
const SETTLE_MS = 400;

interface Position {
  role: string;
  company: string;
  country: string;
}

/**
 * The earlier resumes that one for this position can start from, the best first. They are
 * read again when the position changes, whenever `wanted` turns true, because documents and
 * entries may have been deleted in another view, and when a run or a save starts or ends.
 * It is an offer only: when they cannot be read, the last ones stay.
 */
export function useStartingResumes(
  api: StudioApiClient,
  wanted: boolean,
  isBusy: boolean,
  { role, company, country }: Position,
): StartingResume[] {
  const [resumes, setResumes] = useState<StartingResume[]>([]);
  const wasRead = useRef(false);

  useEffect(() => {
    if (!wanted) {
      wasRead.current = false;
      setResumes([]);
      return undefined;
    }
    const controller = new AbortController();
    const position = { role: role.trim(), company: company.trim(), country: country.trim() };
    const timer = setTimeout(
      () => {
        wasRead.current = true;
        api.fetchStartingResumes(position, controller.signal).then(
          (answer) => {
            if (!controller.signal.aborted) {
              setResumes(answer.resumes);
            }
          },
          () => undefined,
        );
      },
      wasRead.current ? SETTLE_MS : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [api, wanted, isBusy, role, company, country]);

  return resumes;
}
