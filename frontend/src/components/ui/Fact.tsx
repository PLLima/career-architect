import type { LucideIcon } from 'lucide-react';

/** One fact on a card, such as a place or a day, with its icon. */
export function Fact({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
      {children}
    </span>
  );
}
