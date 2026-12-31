import { useState } from 'react';

/** Which chapters of a long list are open, by their keys. */
export function useOpenChapters(startsOpen: readonly string[] = []) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(startsOpen));
  return {
    isOpen: (key: string): boolean => open.has(key),
    toggle: (key: string) =>
      setOpen((now) =>
        now.has(key) ? new Set([...now].filter((other) => other !== key)) : new Set([...now, key]),
      ),
  };
}
