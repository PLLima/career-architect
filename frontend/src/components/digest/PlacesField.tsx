import { X } from 'lucide-react';
import { useId, useMemo } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { WantedPlace } from '../../api/digestTypes';
import { useFocusAfterRemoval } from '../../hooks/useFocusAfterRemoval';
import { useRegions } from '../../hooks/useRegions';
import { countryName, countryOptions } from '../../utils/countries';
import { MAX_COUNTRIES, MAX_REGIONS } from '../../utils/wantedNumbers';
import { FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { SelectMenu } from '../ui/SelectMenu';
import { ChosenPill } from './ChosenPill';

const TEXT_CLASS = 'cursor-text select-text text-[11px] leading-relaxed text-text-muted';

interface ChosenPlaceProps {
  place: WantedPlace;
  /** Every region of the country, as soon as they are known. */
  regions: readonly string[] | null | undefined;
  onChange: (regions: string[]) => void;
  onRemove: () => void;
  onLoadAgain: () => void;
}

/** One country: all of it, or some of its regions. */
function ChosenPlace({
  place: { country, regions: chosen },
  regions,
  onChange,
  onRemove,
  onLoadAgain,
}: ChosenPlaceProps) {
  const { boxRef, noteRemoval } = useFocusAfterRemoval(chosen, 'pill');
  const left = regions?.filter((region) => !chosen.includes(region)) ?? [];
  return (
    <li className="space-y-1.5 rounded-lg border border-border-subtle bg-surface-base px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 cursor-text select-text text-xs wrap-anywhere text-text-primary">
          <span className="font-medium">{country}</span>
          <span className="text-text-muted">
            {chosen.length === 0 ? ': the whole country' : ': only in'}
          </span>
        </p>
        <button
          type="button"
          data-removes="country"
          aria-label={`Remove ${country}`}
          title={`Remove ${country}`}
          onClick={onRemove}
          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-elevated hover:text-text-primary"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
      <div ref={boxRef} className="space-y-1.5">
        {chosen.length > 0 && (
          <ul aria-label={`Chosen regions of ${country}`} className="flex flex-wrap gap-1.5">
            {chosen.map((region, index) => (
              <li key={region} className="max-w-full">
                <ChosenPill
                  name={region}
                  removes={`${region}, ${country}`}
                  onRemove={() => {
                    noteRemoval(index);
                    onChange(chosen.filter((other) => other !== region));
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        {regions === null ? (
          <p className={TEXT_CLASS}>
            The regions could not be loaded.{' '}
            <button
              type="button"
              onClick={onLoadAgain}
              className="cursor-pointer font-medium text-accent underline underline-offset-2 hover:text-accent-hover"
            >
              Try Again
            </button>
          </p>
        ) : regions?.length === 0 ? null : (
          <SelectMenu
            value=""
            placeholder={regions ? 'Add a region' : 'Loading regions...'}
            options={left.map((region) => ({ value: region, label: region }))}
            onChange={(region) => onChange([...chosen, region])}
            ariaLabel={`Regions of ${country}`}
            searchLabel="Search regions"
            disabled={!regions || left.length === 0 || chosen.length >= MAX_REGIONS}
            className="h-7 w-full"
          />
        )}
      </div>
    </li>
  );
}

interface PlacesFieldProps {
  api: StudioApiClient;
  value: readonly WantedPlace[];
  onChange: (places: WantedPlace[]) => void;
}

/** Any number of countries, and in each of them the whole country or some regions. */
export function PlacesField({ api, value, onChange }: PlacesFieldProps) {
  const id = useId();
  const hintId = useId();
  const { boxRef, noteRemoval } = useFocusAfterRemoval(value, 'country');
  const countries = useMemo(() => value.map(({ country }) => country), [value]);
  const { regions, load } = useRegions(api, countries);
  const isFull = value.length >= MAX_COUNTRIES;

  return (
    <div ref={boxRef} className="space-y-1.5">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Countries and regions
      </label>
      <SelectMenu
        id={id}
        value=""
        placeholder="Add a country"
        options={countryOptions('en').filter(({ label }) => !countries.includes(label))}
        onChange={(code) => onChange([...value, { country: countryName(code), regions: [] }])}
        ariaLabel="Countries"
        ariaDescribedBy={hintId}
        searchLabel="Search countries"
        disabled={isFull}
        className="h-8 w-full sm:w-72"
      />
      <p id={hintId} className={TEXT_CLASS}>
        {value.length === 0
          ? 'Without a country, jobs from everywhere are shown.'
          : 'A job that does not say where it is stays on the list with a note.'}
        {isFull && ` You can choose at most ${MAX_COUNTRIES} countries.`}
      </p>
      {value.length > 0 && (
        <ul aria-label="Chosen countries" className="grid items-start gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {value.map((place, index) => (
            <ChosenPlace
              key={place.country}
              place={place}
              regions={regions[place.country]}
              onChange={(chosen) =>
                onChange(
                  value.map((other) => (other === place ? { ...place, regions: chosen } : other)),
                )
              }
              onRemove={() => {
                noteRemoval(index);
                onChange(value.filter((other) => other !== place));
              }}
              onLoadAgain={() => void load(place.country)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
