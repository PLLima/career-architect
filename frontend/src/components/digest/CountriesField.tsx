import { X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { countryName, countryOptions } from '../../utils/countries';
import { FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { SelectMenu } from '../ui/SelectMenu';

/** The service stores so many. */
const MAX_COUNTRIES = 50;

interface CountriesFieldProps {
  /** English names. */
  value: readonly string[];
  onChange: (countries: string[]) => void;
}

/** Any number of countries, each chosen from the list and shown with a button to remove it. */
export function CountriesField({ value, onChange }: CountriesFieldProps) {
  const id = useId();
  const hintId = useId();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const removedAt = useRef<number | null>(null);
  const isFull = value.length >= MAX_COUNTRIES;

  // The button that removes a country goes with it, so the keyboard goes on at the next one.
  useEffect(() => {
    if (removedAt.current !== null) {
      const buttons = boxRef.current?.querySelectorAll<HTMLElement>('[data-country]') ?? [];
      const next = buttons[Math.min(removedAt.current, buttons.length - 1)];
      (next ?? boxRef.current?.querySelector<HTMLElement>('button'))?.focus();
      removedAt.current = null;
    }
  }, [value]);

  return (
    <div ref={boxRef} className="space-y-1.5">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Countries (optional)
      </label>
      <SelectMenu
        id={id}
        value=""
        placeholder="Add a country"
        options={countryOptions('en').filter(({ label }) => !value.includes(label))}
        onChange={(code) => onChange([...value, countryName(code)])}
        ariaLabel="Countries"
        ariaDescribedBy={hintId}
        searchLabel="Search countries"
        disabled={isFull}
        className="h-8 w-full sm:w-72"
      />
      {value.length > 0 && (
        <ul aria-label="Chosen countries" className="flex flex-wrap gap-1.5">
          {value.map((country, index) => (
            <li key={country}>
              <button
                type="button"
                data-country
                aria-label={`Remove ${country}`}
                onClick={() => {
                  removedAt.current = index;
                  onChange(value.filter((other) => other !== country));
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-subtle bg-surface-elevated px-2.5 py-0.5 text-left text-[11px] font-medium text-text-secondary transition-colors hover:border-accent/50 hover:text-text-primary"
              >
                {country}
                <X aria-hidden="true" className="h-3 w-3 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p
        id={hintId}
        className="cursor-text select-text text-[11px] leading-relaxed text-text-muted"
      >
        {value.length === 0
          ? 'Without a country, jobs from everywhere are shown.'
          : `Remote jobs, and jobs that do not say where they are, are shown, too.${
              isFull ? ` You can choose at most ${MAX_COUNTRIES} countries.` : ''
            }`}
      </p>
    </div>
  );
}
