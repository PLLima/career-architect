import { type FocusEvent, type ReactNode, useId, useRef } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { FIELD_LABEL_CLASS, FieldError } from '../ui/CheckedField';
import { choiceCardClass } from '../ui/choiceCard';

interface FollowChoiceProps {
  label: string;
  /** Whether it is what the Career Database says, which can change with it. */
  follows: boolean;
  /** What that is now. */
  followed: string;
  /** What is wrong with an own choice. */
  error: string | undefined;
  onChange: (follows: boolean) => void;
  /** Where somebody chooses. */
  children: ReactNode;
}

/** What the Career Database says, or the person's own choice of several answers. */
export function FollowChoice({
  label,
  follows,
  followed,
  error,
  onChange,
  children,
}: FollowChoiceProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const name = useId();
  const { shownError, errorId, showError, inputProps } = useFieldError(
    follows ? undefined : error,
  );

  const handleBlur = ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
    if (!currentTarget.contains(relatedTarget)) {
      showError();
    }
  };

  const source = (value: boolean, title: string, about: string) => (
    <label className={`items-start ${choiceCardClass(follows === value)}`}>
      <input
        type="radio"
        name={name}
        checked={follows === value}
        onChange={() => onChange(value)}
        className="mt-0.5 accent-accent"
      />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-[11px] leading-relaxed wrap-anywhere text-text-muted">
          {about}
        </span>
      </span>
    </label>
  );

  return (
    <fieldset className="min-w-0 space-y-2" onBlur={handleBlur}>
      <legend className={FIELD_LABEL_CLASS}>{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {source(true, 'Follow my Career Database', followed)}
        {source(false, 'Choose myself', 'Stays as it is until you change it here.')}
      </div>
      {!follows && (
        <div
          ref={boxRef}
          role="group"
          aria-label={`${label}: your choice`}
          aria-describedby={shownError ? errorId : undefined}
        >
          {children}
        </div>
      )}
      {/* Tells the form about an error, which a group of checkboxes cannot. */}
      <input
        {...inputProps}
        aria-hidden="true"
        tabIndex={-1}
        onChange={() => {}}
        value={follows ? 'follows' : ''}
        onFocus={() => boxRef.current?.querySelector<HTMLElement>('input, button')?.focus()}
        className="sr-only"
      />
      <FieldError id={errorId} error={shownError} />
    </fieldset>
  );
}
