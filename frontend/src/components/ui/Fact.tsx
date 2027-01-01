import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface FactProps {
  icon: LucideIcon;
  /** Language of the words, when it is not that of the interface. */
  lang?: string;
  children: ReactNode;
}

/** One fact on a card, such as a place or a day, with its icon. */
export function Fact({ icon: Icon, lang, children }: FactProps) {
  return (
    <span lang={lang} className="inline-flex items-start gap-1">
      {/* Next to the first line, also when there are several. */}
      <Icon aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
