import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import type { CSSProperties, KeyboardEvent, ReactNode, RefObject } from 'react';
import { useDialog } from '../../hooks/useDialog';
import { POPOVER_CLASS } from '../../hooks/usePopover';

/** What a field gives the calendar it opens. */
export interface CalendarProps {
  /** What is chosen, e.g. "Choose the start date". */
  label: string;
  value: string;
  onChoose: (value: string) => void;
  onClose: () => void;
  popoverRef: RefObject<HTMLDivElement | null>;
  style: CSSProperties;
}

interface CalendarStep {
  label: string;
  disabled: boolean;
  onClick: () => void;
}

interface CalendarFrameProps
  extends Pick<CalendarProps, 'label' | 'onClose' | 'popoverRef' | 'style'> {
  previous: CalendarStep;
  next: CalendarStep;
  title: ReactNode;
  /** Name and columns of the cells. */
  cellsLabel: string;
  cellsClass: string;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

function StepButton({ icon: Icon, label, ...button }: CalendarStep & { icon: LucideIcon }) {
  return (
    <button
      type="button"
      aria-label={label}
      {...button}
      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-secondary hover:bg-surface-elevated hover:text-text-primary disabled:cursor-default disabled:opacity-35"
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

/** The dialog of a calendar: its title between the steps back and forward, and its cells. */
export function CalendarFrame({
  label,
  onClose,
  popoverRef,
  style,
  previous,
  next,
  title,
  cellsLabel,
  cellsClass,
  onKeyDown,
  children,
}: CalendarFrameProps) {
  const dialogRef = useDialog(onClose);
  return (
    <div
      ref={(element) => {
        dialogRef.current = element;
        popoverRef.current = element;
      }}
      role="dialog"
      aria-label={label}
      style={style}
      className={`${POPOVER_CLASS} w-60 overflow-y-auto p-2`}
    >
      <div className="mb-1 flex items-center justify-between gap-1">
        <StepButton icon={ChevronLeft} {...previous} />
        {title}
        <StepButton icon={ChevronRight} {...next} />
      </div>
      <div
        role="group"
        aria-label={cellsLabel}
        onKeyDown={onKeyDown}
        className={`grid gap-1 ${cellsClass}`}
      >
        {children}
      </div>
    </div>
  );
}

interface CalendarCellProps {
  name: string;
  text: string;
  isChosen: boolean;
  isDisabled: boolean;
  /** Given to the one cell that Tab stops on. */
  activeRef?: RefObject<HTMLButtonElement | null>;
  style?: CSSProperties;
  onChoose: () => void;
}

export function CalendarCell({
  name,
  text,
  isChosen,
  isDisabled,
  activeRef,
  style,
  onChoose,
}: CalendarCellProps) {
  return (
    <button
      ref={activeRef}
      type="button"
      aria-label={name}
      aria-pressed={isChosen}
      // Still reachable, so that the arrow keys never lose their place.
      aria-disabled={isDisabled || undefined}
      tabIndex={activeRef ? 0 : -1}
      style={style}
      onClick={() => !isDisabled && onChoose()}
      className={`h-9 rounded-md tabular-nums ${
        isDisabled
          ? 'cursor-not-allowed text-text-muted opacity-45'
          : isChosen
            ? 'cursor-pointer bg-accent font-semibold text-white'
            : 'cursor-pointer text-text-primary hover:bg-surface-elevated'
      }`}
    >
      {text}
    </button>
  );
}
