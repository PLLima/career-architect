import { type InputHTMLAttributes, type ReactNode, type RefObject, useId } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { type Check, tooLong } from '../../utils/contactChecks';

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

/** The hint of a field and what is wrong with it, for a screen reader. */
const describedByAll = (...ids: (string | undefined)[]): string | undefined =>
  ids.filter(Boolean).join(' ') || undefined;

interface CheckedFieldProps
  extends Pick<
    InputHTMLAttributes<HTMLInputElement>,
    | 'inputMode'
    | 'autoComplete'
    | 'required'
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
        aria-describedby={describedByAll(describedBy, inputProps['aria-describedby'])}
      />
      <FieldError id={errorId} error={shownError} />
    </div>
  );
}

export interface CheckedAreaProps {
  label: string;
  value: string;
  /** Most characters. */
  max: number;
  /** What to enter, e.g. "the answer", when it cannot be empty. */
  what?: string;
  rows?: number;
  placeholder?: string;
  /** What else is wrong with it. */
  findError?: (text: string) => string | undefined;
  onChange: (value: string) => void;
  /** The hint of the field, next to what is wrong with it. */
  describedBy?: string;
  /** What belongs under the field, such as the links in it. */
  below?: (field: RefObject<HTMLTextAreaElement | null>) => ReactNode;
}

/** A longer text that is checked: it is never cut, and says when there is too much of it. */
export function CheckedArea({
  label,
  value,
  max,
  what,
  rows = 4,
  placeholder,
  findError,
  onChange,
  describedBy,
  below,
}: CheckedAreaProps) {
  const id = useId();
  const text = value.trim();
  const { shownError, errorId, showError, inputProps } = useFieldError<HTMLTextAreaElement>(
    what && !text ? `Enter ${what}.` : text.length > max ? tooLong(max) : findError?.(text),
  );
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={showError}
        className={`${FIELD_INPUT_CLASS.replace('h-8 ', '')} resize-y py-1.5 leading-relaxed`}
        {...inputProps}
        aria-describedby={describedByAll(describedBy, inputProps['aria-describedby'])}
      />
      <FieldError id={errorId} error={shownError} />
      {below?.(inputProps.ref)}
    </div>
  );
}
