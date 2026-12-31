import { ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { revealFieldErrors } from '../../hooks/useFieldError';

interface CollapsibleFieldsProps {
  title: string;
  /** What is behind it, for whoever does not know that yet. */
  detail?: string;
  icon: LucideIcon;
  startsOpen?: boolean;
  testId?: string;
  children: ReactNode;
}

/** Fields of a form that are seldom needed, behind their title. */
export function CollapsibleFields({
  title,
  detail,
  icon: Icon,
  startsOpen = false,
  testId,
  children,
}: CollapsibleFieldsProps) {
  const [open, setOpen] = useState(startsOpen);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const Chevron = open ? ChevronDown : ChevronRight;

  // Stays open while something in it is wrong, or its error would be out of sight.
  const toggle = () => setOpen(!open || revealFieldErrors(boxRef.current));

  return (
    <div
      ref={boxRef}
      data-testid={testId}
      className="rounded-xl border border-border-subtle bg-surface-base/70"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-text-secondary transition hover:text-text-primary"
      >
        <span className="inline-flex items-center gap-1.5">
          <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          <span>
            {title}
            {detail && <span className="ml-1.5 font-normal text-text-muted">{detail}</span>}
          </span>
        </span>
        <Chevron aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-muted" />
      </button>
      {open && (
        <div className="space-y-3 border-t border-border-subtle px-3.5 py-3">{children}</div>
      )}
    </div>
  );
}
