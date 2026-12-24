import type { LocalizedString, ProfileLocale } from '../../api/profileTypes';
import { countryNames, countryOptions, findCountry } from '../../utils/countries';
import { ChosenField } from './ChosenField';
import { SelectMenu } from './SelectMenu';

const NO_COUNTRY: Record<ProfileLocale, string> = {
  en: 'No country',
  fr: 'Aucun pays',
  'pt-br': 'Nenhum país',
};

interface CountrySelectProps {
  id?: string;
  label: string;
  /** The country as it is written, in any language. */
  value: string;
  onChange: (code: string) => void;
  /** The language the countries are listed in. */
  locale?: ProfileLocale;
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
  locale = 'en',
  optional = false,
  disabled,
  describedBy,
  className,
}: CountrySelectProps) {
  const code = findCountry(value) ?? '';
  const none = { value: '', label: NO_COUNTRY[locale], lang: locale };
  return (
    <SelectMenu
      id={id}
      // Text that names no country is shown, but is not a choice.
      value={code || (value.trim() ? 'unknown' : '')}
      options={optional ? [none, ...countryOptions(locale)] : countryOptions(locale)}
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
  activeLocale: ProfileLocale;
  onChange: (value: LocalizedString) => void;
}

/** The country of an entry, chosen once for all languages. */
export function CountryField({ label, value, activeLocale, onChange }: CountryFieldProps) {
  const names = Object.values(value).filter((name) => name?.trim()) as string[];
  const known = names.find((name) => findCountry(name));
  const text = known ?? names[0] ?? '';

  return (
    <ChosenField
      label={label}
      value={text}
      error={text && !known ? `Choose a country from the list instead of “${text}”.` : undefined}
    >
      {(list) => (
        <CountrySelect
          {...list}
          label={label}
          value={text}
          locale={activeLocale}
          optional
          onChange={(code) => onChange(countryNames(code))}
        />
      )}
    </ChosenField>
  );
}
