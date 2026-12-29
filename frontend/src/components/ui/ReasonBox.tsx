import type { ReactNode } from 'react';

interface ReasonBoxProps {
  title: string;
  /** How it counts. */
  about: string;
  /** What there is to say about it, such as why it does not count. */
  why?: string;
  children?: ReactNode;
}

/** One part of a number, with how much it counts and what it is made of. */
export function ReasonBox({ title, about, why, children }: ReasonBoxProps) {
  return (
    <section className="space-y-2.5 rounded-lg border border-border-subtle bg-surface-base px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h5 className="cursor-text select-text text-xs font-semibold text-text-primary">{title}</h5>
        <span className="cursor-text select-text text-[11px] text-text-muted">{about}</span>
      </div>
      {why && (
        <p className="cursor-text select-text text-xs leading-relaxed wrap-anywhere text-text-muted">
          {why}
        </p>
      )}
      {children}
    </section>
  );
}
