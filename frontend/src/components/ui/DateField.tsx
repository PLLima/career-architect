import { CalendarDays } from 'lucide-react';
import { type FocusEvent, type ReactNode, useCallback, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFieldError } from '../../hooks/useFieldError';
import { usePopover } from '../../hooks/usePopover';
import type { Check } from '../../utils/contactChecks';
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS, FieldError } from './CheckedField';
import type { CalendarProps } from './CalendarFrame';

export interface DateFieldProps {
  label: string;
  /** What the calendar is for, e.g. "Choose the start date". */
  calendarLabel: string;
  value: string;
  check: Check;
  onChange: (value: string) => void;
  /** Called with a date that is complete: chosen, or typed and left. */
  onComplete?: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Next to the label, such as a checkbox. */
  extra?: ReactNode;
  /** Above a list, where labels are smaller than in a form. */
  labelClass?: string;
}

interface AnyDateFieldProps extends DateFieldProps {
  /** What was typed as it is stored, or `null`. */
  read: (text: string) => string | null;
  calendar: (props: CalendarProps) => ReactNode;
}

/**
 * A month or a day, chosen from a calendar or typed in any usual way. Leaving the field
 * writes it as it is stored, or says what to enter.
 */
export function DateField({
  label,
  calendarLabel,
  value,
  check,
  onChange,
  onComplete,
  disabled = false,
  placeholder,
  extra,
  labelClass,
  read,
  calendar,
}: AnyDateFieldProps) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const [isOpen, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  const { left, top, bottom, maxHeight } = usePopover({
    open: isOpen,
    onClose: close,
    triggerRef: boxRef,
    popoverRef,
    minWidth: 240,
    roomBelow: 240,
  });
  const { error } = check(value);
  const { shownError, errorId, showError, inputProps } = useFieldError(
    disabled ? undefined : error,
  );
  // "9/2025" stays as it is typed until the field is left.
  const text = (read(typed) ?? typed) === value ? typed : value;

  const complete = (date: string) => {
    setTyped('');
    if (date !== value) {
      onChange(date);
    }
    onComplete?.(date);
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (event.currentTarget.contains(next) || popoverRef.current?.contains(next)) {
      return;
    }
    showError();
    if (!error && value) {
      complete(value);
    }
  };

  return (
    <div className="space-y-1">
      <div className={labelClass ? '' : 'flex min-h-5 items-center justify-between gap-2'}>
        <label htmlFor={id} className={labelClass ?? FIELD_LABEL_CLASS}>
          {label}
        </label>
        {extra}
      </div>
      <div ref={boxRef} className="relative" onBlur={handleBlur}>
        <input
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setTyped(event.target.value);
            onChange(read(event.target.value) ?? event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && onComplete && text.trim()) {
              event.preventDefault();
              if (error) {
                showError();
              } else {
                complete(value);
              }
            }
          }}
          className={`${FIELD_INPUT_CLASS} pr-9 font-mono`}
          {...inputProps}
        />
        <button
          type="button"
          aria-label={calendarLabel}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          disabled={disabled}
          onClick={(event) => {
            // Not every system focuses a button that is clicked, and the focus comes back here.
            event.currentTarget.focus();
            setOpen(!isOpen);
          }}
          className="absolute inset-y-0 right-0 inline-flex w-8 cursor-pointer items-center justify-center rounded-r-lg text-text-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          <CalendarDays aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
      <FieldError id={errorId} error={shownError} />
      {isOpen &&
        createPortal(
          calendar({
            label: calendarLabel,
            value,
            popoverRef,
            style: { left, top, bottom, maxHeight },
            onClose: close,
            onChoose: (date) => {
              close();
              complete(date);
            },
          }),
          document.body,
        )}
    </div>
  );
}
