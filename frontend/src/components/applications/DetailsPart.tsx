import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

interface DetailsPartProps {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
  /** For a part that something leads to: its title takes the focus. */
  headingRef?: Ref<HTMLHeadingElement>;
}

/** One part of the details of an application, under its title. */
export function DetailsPart({ title, icon: Icon, children, headingRef }: DetailsPartProps) {
  return (
    <section className="space-y-2">
      <h4
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        className="flex scroll-mt-4 cursor-text select-text items-center gap-1.5 text-xs font-semibold text-text-primary"
      >
        <Icon aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
        {title}
      </h4>
      {children}
    </section>
  );
}
