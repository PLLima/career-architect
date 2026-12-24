import { useId, useRef } from 'react';
import type { LocalizedString } from '../../api/profileTypes';
import { useFieldError } from '../../hooks/useFieldError';
import { COUNTRY_OPTIONS, countryNames, findCountry } from '../../utils/countries';
import { FIELD_LABEL_CLASS, FieldError } from './CheckedField';
import { SelectMenu } from './SelectMenu';

const NO_COUNTRY = { value: '', label: 'No country' };

interface CountrySelectProps {
  id?: string;
  label: string;
  /** The country as it is written, in any language. */
  value: string;
  onChange: (code: string) => void;
  /** Offers to choose none. */
  optional?: boolean;
  disabled?: boolean;
  describedBy?: string;
  className?: string;
}

/** A country, found in the list by any of its names. */
export function CountrySelect({
  id,
  label,
  value,
  onChange,
  optional = false,
  disabled,
  describedBy,
  className,
}: CountrySelectProps) {
  const code = findCountry(value) ?? '';
  return (
    <SelectMenu
      id={id}
      // Text that names no country is shown, but is not a choice.
      value={code || (value.trim() ? 'unknown' : '')}
      options={optional ? [NO_COUNTRY, ...COUNTRY_OPTIONS] : COUNTRY_OPTIONS}
      onChange={onChange}
      ariaLabel={label}
      ariaDescribedBy={describedBy}
      placeholder={value.trim() || 'Choose a country'}
      searchLabel="Search countries"
      disabled={disabled}
      className={className}
    />
  );
}

interface CountryFieldProps {
  label: string;
  value: LocalizedString;
  onChange: (value: LocalizedString) => void;
}

/** The country of an entry, chosen once for all languages. */
export function CountryField({ label, value, onChange }: CountryFieldProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const names = Object.values(value).filter((name) => name?.trim()) as string[];
  const known = names.find((name) => findCountry(name));
  const text = known ?? names[0] ?? '';
  const error = text && !known ? `Choose a country from the list instead of “${text}”.` : undefined;
  const { shownError, errorId, showError, inputProps } = useFieldError(error);

  return (
    <div
      ref={boxRef}
      className="space-y-1"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          showError();
        }
      }}
    >
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      <CountrySelect
        id={id}
        label={label}
        value={text}
        optional
        describedBy={shownError ? errorId : undefined}
        onChange={(code) => onChange(countryNames(code))}
        className={`h-8 w-full ${shownError ? 'border-red-500!' : ''}`}
      />
      {/* Tells the form about an error, which a button cannot. */}
      <input
        {...inputProps}
        aria-hidden="true"
        tabIndex={-1}
        onChange={() => {}}
        value={text}
        onFocus={() => boxRef.current?.querySelector('button')?.focus()}
        className="sr-only"
      />
      <FieldError id={errorId} error={shownError} />
    </div>
  );
}
