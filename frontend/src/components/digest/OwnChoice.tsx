import { type FocusEvent, useId, useRef } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { FIELD_LABEL_CLASS, FieldError } from '../ui/CheckedField';
import { choiceCardClass } from '../ui/choiceCard';

interface OwnChoiceProps {
  label: string;
  /** Whether it is what the Career Database says, which can change with it. */
  follows: boolean;
  /** What that is now. */
  followed: string;
  options: readonly { value: string; label: string; detail?: string }[];
  chosen: readonly string[];
  /** Said when nothing is chosen, unless that is fine. */
  nothingChosen: string | undefined;
  /** Whether the dialog begins here. */
  isFirst?: boolean;
  onChange: (change: { follows: boolean } | { chosen: string[] }) => void;
}

/** What the Career Database says, or the person's own choice of several answers. */
export function OwnChoice({
  label,
  follows,
  followed,
  options,
  chosen,
  nothingChosen,
  isFirst = false,
  onChange,
}: OwnChoiceProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const name = useId();
  const { shownError, errorId, showError, inputProps } = useFieldError(
    !follows && chosen.length === 0 ? nothingChosen : undefined,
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
        data-starts-here={isFirst && follows === value ? true : undefined}
        onChange={() => onChange({ follows: value })}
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
          className="grid gap-x-4 gap-y-1.5 rounded-lg border border-border-subtle p-3 sm:grid-cols-2"
        >
          {options.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                checked={chosen.includes(option.value)}
                onChange={(event) =>
                  onChange({
                    chosen: event.target.checked
                      ? [...chosen, option.value]
                      : chosen.filter((value) => value !== option.value),
                  })
                }
                className="mt-0.5 accent-accent"
              />
              <span className="min-w-0 wrap-anywhere text-text-primary">
                {option.label}
                {option.detail && <span className="text-text-muted"> ({option.detail})</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      {/* Tells the form about an error, which a group of checkboxes cannot. */}
      <input
        {...inputProps}
        aria-hidden="true"
        tabIndex={-1}
        onChange={() => {}}
        value={chosen.join(', ')}
        onFocus={() => boxRef.current?.querySelector('input')?.focus()}
        className="sr-only"
      />
      <FieldError id={errorId} error={shownError} />
    </fieldset>
  );
}
