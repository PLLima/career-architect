import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Ref } from 'react';

interface WhyButtonProps {
  isOpen: boolean;
  /** The reasons that it shows. */
  controls: string;
  /** What the reasons are for, where several of these buttons are on a page. */
  describedBy?: string;
  className: string;
  ref?: Ref<HTMLButtonElement>;
  onToggle: () => void;
}

/** Shows how a number came about, and hides it again. */
export function WhyButton({
  isOpen,
  controls,
  describedBy,
  className,
  ref,
  onToggle,
}: WhyButtonProps) {
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={isOpen}
      aria-controls={isOpen ? controls : undefined}
      aria-describedby={describedBy}
      onClick={onToggle}
      className={className}
    >
      <Chevron aria-hidden="true" className="h-3.5 w-3.5" />
      {isOpen ? 'Hide Why' : 'Show Why'}
    </button>
  );
}
