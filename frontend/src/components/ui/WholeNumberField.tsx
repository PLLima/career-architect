import { type KeyboardEvent, useState } from 'react';
import { checkWholeNumber } from '../../utils/entryChecks';
import { CheckedField } from './CheckedField';

interface WholeNumberFieldProps {
  label: string;
  value: unknown;
  min: number;
  max: number;
  /** Gets every number that is right, and nothing else. */
  onChange: (value: number) => void;
  describedBy?: string;
}

/**
 * A whole number, typed or stepped with the arrow keys. What is typed wrong stays in the
 * field, which says so, instead of becoming another number.
 */
export function WholeNumberField({
  label,
  value,
  min,
  max,
  onChange,
  describedBy,
}: WholeNumberFieldProps) {
  const [wrong, setWrong] = useState<string | null>(null);
  const text = wrong ?? String(value ?? '');
  const check = checkWholeNumber(min, max);
  const { value: stored } = check(text);

  const enter = (typed: string) => {
    const { value: next } = check(typed);
    setWrong(next === undefined ? typed : null);
    if (next !== undefined) {
      onChange(Number(next));
    }
  };

  const step = (event: KeyboardEvent<HTMLInputElement>) => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (by) {
      event.preventDefault();
      const number = stored === undefined ? Number.parseInt(text, 10) || min : Number(stored) + by;
      enter(String(Math.min(Math.max(number, min), max)));
    }
  };

  return (
    <CheckedField
      label={label}
      value={text}
      check={check}
      onChange={enter}
      onKeyDown={step}
      describedBy={describedBy}
      inputMode="numeric"
      autoComplete="off"
      role="spinbutton"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={stored === undefined ? undefined : Number(stored)}
    />
  );
}
