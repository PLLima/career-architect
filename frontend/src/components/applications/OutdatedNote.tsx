import type { ReactNode } from 'react';

/** Says that something was made from what has changed since. */
export function OutdatedNote({ children }: { children: ReactNode }) {
  return (
    <p className="cursor-text select-text rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-warning">
      {children}
    </p>
  );
}
