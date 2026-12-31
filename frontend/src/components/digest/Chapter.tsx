import { ChevronDown, ChevronRight } from 'lucide-react';
import { type ReactNode, useId } from 'react';

interface ChapterProps {
  name: string;
  /** How many entries it has, and what is worth knowing about them. */
  detail: string;
  /** Something in it is chosen, which `detail` names. */
  isMarked?: boolean;
  headingLevel: 'h3' | 'h4';
  isOpen: boolean;
  onToggle: () => void;
  /** Stands in front of the name, such as one switch for everything in the chapter. */
  control?: ReactNode;
  /** What went wrong with the chapter itself. */
  problem?: string;
  className?: string;
  children: ReactNode;
}

/** One of the parts of a very long list, which shows its entries when its name is pressed. */
export function Chapter({
  name,
  detail,
  isMarked = false,
  headingLevel: Heading,
  isOpen,
  onToggle,
  control,
  problem,
  className,
  children,
}: ChapterProps) {
  const id = useId();
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <li className={className}>
      <div className="flex items-center gap-2.5 pl-3.5">
        {control}
        <Heading className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={isOpen ? id : undefined}
            onClick={onToggle}
            className="group flex w-full cursor-pointer items-center gap-3 rounded-lg py-2.5 pr-3.5 text-left"
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-xs font-semibold wrap-anywhere text-text-primary group-hover:text-accent">
                {name}
              </span>
              <span
                className={`text-[11px] wrap-anywhere tabular-nums ${
                  isMarked ? 'text-accent' : 'text-text-muted'
                }`}
              >
                {detail}
              </span>
            </span>
            <Chevron
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-text-muted group-hover:text-accent"
            />
          </button>
        </Heading>
      </div>
      {problem && (
        <p
          role="alert"
          className="cursor-text select-text px-3.5 pb-2.5 text-xs wrap-anywhere text-danger"
        >
          {problem}
        </p>
      )}
      {isOpen && (
        <div id={id} className="border-t border-border-subtle bg-surface-base/50">
          {children}
        </div>
      )}
    </li>
  );
}
