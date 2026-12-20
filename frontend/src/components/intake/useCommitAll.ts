import { useCallback, useEffect, useRef, useState } from 'react';

/** What a review card lets the "Commit all" button do. */
export interface IntakeCardHandle {
  /**
   * Save (or delete) the card's entry. Resolves to false when it was not
   * saved: the card then shows an error or a question to answer first.
   */
  save: () => Promise<boolean>;
}

/**
 * Saves several review cards one after another, stopping at the first one
 * that fails or needs an answer. Each step waits for the previous save to
 * reach the screen, so every card checks against the updated profile.
 */
export function useCommitAll() {
  const cardsRef = useRef(new Map<number, IntakeCardHandle>());
  const savingRef = useRef(false);
  const [queue, setQueue] = useState<readonly number[]>([]);
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);

  useEffect(() => {
    const [key, ...rest] = queue;
    if (key === undefined || savingRef.current) {
      return;
    }
    const step = async () => {
      savingRef.current = true;
      // A card discarded meanwhile is skipped.
      const saved = (await cardsRef.current.get(key)?.save()) ?? true;
      savingRef.current = false;
      setStoppedAt(saved ? null : key);
      setQueue(saved ? rest : []);
    };
    void step();
  }, [queue]);

  /** Ref callback registering the card of draft `key`. */
  const registerCard = useCallback(
    (key: number) => (handle: IntakeCardHandle | null) => {
      if (handle) {
        cardsRef.current.set(key, handle);
      } else {
        cardsRef.current.delete(key);
      }
    },
    [],
  );

  const commitAll = useCallback((keys: readonly number[]) => {
    setStoppedAt(null);
    setQueue(keys);
  }, []);

  return { committingAll: queue.length > 0, stoppedAt, commitAll, registerCard };
}
