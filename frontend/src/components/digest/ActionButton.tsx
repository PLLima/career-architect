import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { smallButtonClass } from '../ui/dialogButtons';

interface ActionButtonProps {
  icon: LucideIcon;
  children: ReactNode;
  /** What it is about, where several of these buttons are on a page. */
  describedBy?: string;
  /** Not `disabled`, which would take the focus away from whoever just pressed it. */
  isOff?: boolean;
  /** Why it is off. */
  title?: string;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
  onClick: () => void;
}

/** One thing that can be done here; it keeps the focus while something else is under way. */
export function ActionButton({
  icon: Icon,
  children,
  describedBy,
  isOff = false,
  title,
  className = smallButtonClass,
  ref,
  onClick,
}: ActionButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-describedby={describedBy}
      aria-disabled={isOff}
      title={title}
      onClick={() => {
        if (!isOff) {
          onClick();
        }
      }}
      className={`${className} aria-disabled:cursor-not-allowed aria-disabled:opacity-45`}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {children}
    </button>
  );
}
