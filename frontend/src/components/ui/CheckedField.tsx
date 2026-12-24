import { type InputHTMLAttributes, useId } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import type { Check } from '../../utils/contactChecks';

export const FIELD_INPUT_CLASS =
  'h-8 w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 text-xs text-text-primary outline-none focus:border-accent disabled:opacity-50 aria-invalid:border-red-500';

export const FIELD_LABEL_CLASS =
  'cursor-text select-text block leading-5 text-xs font-medium text-text-secondary';

/** What is wrong with a field, under it. */
export function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return error ? (
    <p id={id} role="alert" className="cursor-text select-text text-[11px] leading-4 text-danger">
      {error}
    </p>
  ) : null;
}

interface CheckedFieldProps
  extends Pick<
    InputHTMLAttributes<HTMLInputElement>,
    | 'inputMode'
    | 'autoComplete'
    | 'required'
    | 'list'
    | 'placeholder'
    | 'role'
    | 'onKeyDown'
    | 'aria-valuemin'
    | 'aria-valuemax'
    | 'aria-valuenow'
  > {
  id?: string;
  label: string;
  value: string;
  check: Check;
  onChange: (value: string) => void;
  /** The hint of the field, next to what is wrong with it. */
  describedBy?: string;
}

/**
 * A text field that is checked: leaving it writes a correct value as it will be stored, and
 * says under it what is wrong with any other.
 */
export function CheckedField({
  id,
  label,
  value,
  check,
  onChange,
  describedBy,
  ...input
}: CheckedFieldProps) {
  const ownId = useId();
  const inputId = id ?? ownId;
  const { value: stored, error } = check(value);
  const { shownError, errorId, showError, inputProps } = useFieldError(error);

  const handleBlur = () => {
    showError();
    if (stored !== undefined && stored !== value) {
      onChange(stored);
    }
  };

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      <input
        id={inputId}
        type="text"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={handleBlur}
        className={FIELD_INPUT_CLASS}
        {...input}
        {...inputProps}
        aria-describedby={
          [describedBy, inputProps['aria-describedby']].filter(Boolean).join(' ') || undefined
        }
      />
      <FieldError id={errorId} error={shownError} />
    </div>
  );
}
