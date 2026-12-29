import type { LucideIcon } from 'lucide-react';

/** One fact on a card, such as a place or a day, with its icon. */
export function Fact({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="inline-flex items-start gap-1">
      {/* Next to the first line, also when there are several. */}
      <Icon aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
