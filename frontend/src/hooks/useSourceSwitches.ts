import { useRef, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { DigestSource } from '../api/digestTypes';
import { errorMessage } from '../utils/errorMessage';
import type { JobDigest } from './useJobDigest';

interface Problem {
  /** The list or the group whose switch was used. */
  at: string;
  message: string;
}

/** A switch that was used, until the service has stored it. */
type Waiting = ReadonlyMap<string, { isOn: boolean; turn: number }>;

/**
 * Which lists a look reads. Each switch answers at once, and the service stores one after the
 * other, so that no late answer shows an older state again.
 */
export function useSourceSwitches(api: StudioApiClient, replace: JobDigest['replace']) {
  const [waiting, setWaiting] = useState<Waiting>(new Map());
  const [problem, setProblem] = useState<Problem | null>(null);
  const queue = useRef(Promise.resolve());
  const turns = useRef(0);

  const change = (at: string, keys: readonly string[], isOn: boolean) => {
    turns.current += 1;
    const turn = turns.current;
    setProblem(null);
    setWaiting((now) => new Map([...now, ...keys.map((key) => [key, { isOn, turn }] as const)]));
    const done = (ended: readonly string[]) =>
      setWaiting(
        (now) =>
          new Map([...now].filter(([key, value]) => value.turn !== turn || !ended.includes(key))),
      );
    queue.current = queue.current.then(async () => {
      for (const key of keys) {
        try {
          replace(await api.switchDigestSource(key, isOn));
          done([key]);
        } catch (err) {
          setProblem({ at, message: errorMessage(err, 'The change could not be saved.') });
          done(keys);
          return;
        }
      }
    });
  };

  return {
    isOn: ({ key, is_on: stored }: DigestSource): boolean => waiting.get(key)?.isOn ?? stored,
    isSaving: waiting.size > 0,
    problemAt: (at: string): string | undefined =>
      problem?.at === at ? problem.message : undefined,
    switchOne: (key: string, isOn: boolean) => change(key, [key], isOn),
    /** Every list of a group that is not that way already. */
    switchAll: (group: string, keys: readonly string[], isOn: boolean) =>
      change(group, keys, isOn),
  };
}

export type SourceSwitches = ReturnType<typeof useSourceSwitches>;
