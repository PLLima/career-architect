import { type ChangeEvent, useMemo, useState } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { checkPhone } from '../../utils/contactChecks';
import {
  type TypedPhone,
  exampleNumber,
  joinPhone,
  phoneCountries,
  readPhone,
  splitCallingCode,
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
 * it there. A calling code that is typed or pasted chooses the country and leaves the number,
 * so correcting the number afterwards never changes the country.
 */
export function PhoneField({ id, label, value, onChange }: PhoneFieldProps) {
  const countries = useMemo(() => phoneCountries(), []);
  const [typed, setTyped] = useState<TypedPhone>(() => readPhone(value));
  const [announcement, setAnnouncement] = useState('');
  const { error } = checkPhone(value);
  const { shownError, errorId, showError, inputProps } = useFieldError(error);

  const change = (next: TypedPhone) => {
    setTyped(next);
    onChange(joinPhone(next));
  };

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value;
    const { inputType } = event.nativeEvent as InputEvent;
    // Many people write the code as 0033. Typing, two zeros may only be a slip.
    const international = inputType === 'insertFromPaste' ? text.replace(/^\s*00/, '+') : text;
    const split = splitCallingCode(international);
    change(split ?? { ...typed, number: text });
    if (split) {
      const chosen = countries.find((country) => country.value === split.country);
      setAnnouncement(`Country: ${chosen?.label} (${chosen?.detail})`);
    }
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
          onChange={handleInput}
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
      <span role="status" className="sr-only">
        {announcement}
      </span>
      <FieldError id={errorId} error={shownError} />
    </div>
  );
}
