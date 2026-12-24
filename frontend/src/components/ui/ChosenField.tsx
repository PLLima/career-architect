import { type FocusEvent, type ReactNode, useId, useRef } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { FIELD_LABEL_CLASS, FieldError } from './CheckedField';

interface ChosenFieldProps {
  label: string;
  /** What is chosen, as text. */
  value: string;
  error: string | undefined;
  children: (list: { id: string; describedBy?: string; className: string }) => ReactNode;
}

/** A list that is checked like a text field: its error is shown on leaving it and on saving. */
export function ChosenField({ label, value, error, children }: ChosenFieldProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const { shownError, errorId, showError, inputProps } = useFieldError(error);

  const handleBlur = ({ currentTarget, relatedTarget }: FocusEvent<HTMLDivElement>) => {
    // Its open list is elsewhere on the page, but going there is not leaving the field.
    if (!currentTarget.contains(relatedTarget) && !relatedTarget?.closest('[data-open-list]')) {
      showError();
    }
  };

  return (
    <div ref={boxRef} className="space-y-1" onBlur={handleBlur}>
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      {children({
        id,
        describedBy: shownError ? errorId : undefined,
        className: `h-8 w-full ${shownError ? 'border-red-500!' : ''}`,
      })}
      {/* Tells the form about an error, which a button cannot. */}
      <input
        {...inputProps}
        aria-hidden="true"
        tabIndex={-1}
        onChange={() => {}}
        value={value}
        onFocus={() => boxRef.current?.querySelector('button')?.focus()}
        className="sr-only"
      />
      <FieldError id={errorId} error={shownError} />
    </div>
  );
}
