import type { PostingInput } from '../../api/applicationTypes';
import { checkRequired } from '../../utils/contactChecks';
import { countryName, findCountry } from '../../utils/countries';
import { CheckedField } from '../ui/CheckedField';
import { ChosenField } from '../ui/ChosenField';
import { CountrySelect } from '../ui/CountrySelect';
import { MAX_NAME_CHARS } from './applicationMeta';

const checkCompany = checkRequired('the company', MAX_NAME_CHARS);
const checkTitle = checkRequired('the job title', MAX_NAME_CHARS);

type Position = Pick<PostingInput, 'title' | 'company' | 'country'>;

interface FieldProps {
  value: string;
  onChange: (value: string) => void;
}

export function CompanyField({ value, onChange }: FieldProps) {
  return (
    <CheckedField label="Company" value={value} check={checkCompany} required onChange={onChange} />
  );
}

/** Where a position is, by the English name of the country. */
export function PositionCountryField({ value, onChange }: FieldProps) {
  return (
    <ChosenField
      label="Country"
      value={value}
      error={findCountry(value) ? undefined : 'Choose a country from the list.'}
    >
      {(list) => (
        <CountrySelect
          {...list}
          label="Country"
          value={value}
          onChange={(code) => onChange(countryName(code))}
        />
      )}
    </ChosenField>
  );
}

/** What a position is known by. */
export function PositionFields({
  value: { title, company, country },
  onChange,
}: {
  value: Position;
  onChange: (change: Partial<Position>) => void;
}) {
  return (
    <>
      <CheckedField
        label="Job title"
        value={title}
        check={checkTitle}
        required
        onChange={(next) => onChange({ title: next })}
      />
      <CompanyField value={company} onChange={(next) => onChange({ company: next })} />
      <PositionCountryField value={country} onChange={(next) => onChange({ country: next })} />
    </>
  );
}
