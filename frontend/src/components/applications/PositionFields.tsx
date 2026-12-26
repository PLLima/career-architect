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
      <CheckedField
        label="Company"
        value={company}
        check={checkCompany}
        required
        onChange={(next) => onChange({ company: next })}
      />
      <ChosenField
        label="Country"
        value={country}
        error={findCountry(country) ? undefined : 'Choose a country from the list.'}
      >
        {(list) => (
          <CountrySelect
            {...list}
            label="Country"
            value={country}
            onChange={(code) => onChange({ country: countryName(code) })}
          />
        )}
      </ChosenField>
    </>
  );
}
