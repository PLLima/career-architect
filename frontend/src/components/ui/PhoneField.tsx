import { useMemo, useState } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { checkPhone } from '../../utils/contactChecks';
import {
  type TypedPhone,
  countryOf,
  exampleNumber,
  joinPhone,
  phoneCountries,
  readPhone,
} from '../../utils/phoneNumbers';
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS, FieldError } from './CheckedField';
import { SelectMenu } from './SelectMenu';

interface PhoneFieldProps {
  id: string;
  label: string;
  /** The stored number, in its international form. */
  value: string;
  onChange: (value: string) => void;
}

/**
 * A phone number: the country, found by name or calling code, and the number as people write
 * it there. A number pasted with its `+` code chooses the country by itself.
 */
export function PhoneField({ id, label, value, onChange }: PhoneFieldProps) {
  const countries = useMemo(() => phoneCountries(), []);
  const [typed, setTyped] = useState<TypedPhone>(() => readPhone(value));
  const { error } = checkPhone(value);
  const { shownError, errorId, showError, inputProps } = useFieldError(error);

  const change = (next: TypedPhone) => {
    setTyped(next);
    onChange(joinPhone(next));
  };

  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      <div className="flex gap-2">
        <SelectMenu
          value={typed.country}
          options={countries}
          onChange={(country) => change({ ...typed, country })}
          ariaLabel="Country of the phone number"
          placeholder="Country"
          searchLabel="Search by country or code"
          className="h-8 w-2/5 shrink-0"
        />
        <input
          id={id}
          type="tel"
          autoComplete="tel"
          value={typed.number}
          placeholder={exampleNumber(typed.country)}
          onChange={(event) => {
            const number = event.target.value;
            change({ country: countryOf(number) || typed.country, number });
          }}
          onBlur={() => {
            showError();
            if (value && !error) {
              setTyped(readPhone(value));
            }
          }}
          className={`${FIELD_INPUT_CLASS} min-w-0 flex-1`}
          {...inputProps}
        />
      </div>
      <FieldError id={errorId} error={shownError} />
    </div>
  );
}
