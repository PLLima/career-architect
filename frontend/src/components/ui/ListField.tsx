import { useId } from 'react';
import { FIELD_LABEL_CLASS } from './CheckedField';
import { SelectMenu, type SelectOption } from './SelectMenu';

interface ListFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** Names the search of a long list. */
  searchLabel?: string;
  className?: string;
}

/** A list with its label, for a choice that cannot be wrong; one that can is a `ChosenField`. */
export function ListField<T extends string>({
  label,
  className = '',
  ...list
}: ListFieldProps<T>) {
  const id = useId();
  return (
    <div className={`min-w-0 space-y-1 ${className}`}>
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      <SelectMenu<T> id={id} ariaLabel={label} {...list} />
    </div>
  );
}
