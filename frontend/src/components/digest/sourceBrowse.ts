import type { DigestSource } from '../../api/digestTypes';
import { type BrowseConfig, type FilterDef, choiceSort } from '../../utils/browse';
import { optionsOf } from '../applications/applicationMeta';
import { byNames, sortByNames } from './nameFilters';
import type { SectorNames } from './sectorNames';
import { SOURCE_PARTS, hasProblem, isInSourcePart } from './sourceMeta';

/** The filter that tiles above the lists show, instead of a menu. */
export const SOURCE_PART_FILTER = 'part';
export const SECTOR_SORT = 'sector';

const NAMES = {
  sector: ({ sector }: DigestSource, sectors: SectorNames) => [
    sectors.get(sector)?.name ?? sector,
  ],
  country: ({ countries }: DigestSource) => countries,
  field: ({ fields }: DigestSource) => fields,
};
const SECTOR = byNames(SECTOR_SORT, 'Sector', 'All sectors', NAMES.sector, 'Search sectors');
const COUNTRY = byNames<DigestSource, SectorNames>(
  'country',
  'Country',
  'All countries',
  NAMES.country,
  'Search countries',
);
const FIELD = byNames<DigestSource, SectorNames>(
  'field',
  'Field',
  'All fields',
  NAMES.field,
  'Search fields',
);
const LAST_LOOK: FilterDef<DigestSource, SectorNames> = {
  key: 'look',
  label: 'Last look',
  allLabel: 'All results',
  options: () => [
    { value: 'problem', label: 'Not read, or only in part' },
    { value: 'fitting', label: 'Had jobs that fit' },
    { value: 'read', label: 'Read, but nothing fit' },
    { value: 'never', label: 'Not read yet' },
  ],
  matches: (source, value) =>
    (hasProblem(source)
      ? 'problem'
      : source.status === 'never'
        ? 'never'
        : source.fitting > 0
          ? 'fitting'
          : 'read') === value,
};

export const SOURCE_BROWSE: BrowseConfig<DigestSource, SectorNames> = {
  filters: [
    {
      key: SOURCE_PART_FILTER,
      label: 'Part of the lists',
      allLabel: SOURCE_PARTS[''],
      scope: true,
      options: () => optionsOf(SOURCE_PARTS).filter(({ value }) => value),
      matches: isInSourcePart,
    },
    SECTOR,
    COUNTRY,
    FIELD,
    LAST_LOOK,
  ],
  sorts: [
    {
      key: SECTOR_SORT,
      label: SECTOR.label,
      value: ({ sector }, sectors) => sectors.get(sector)?.at ?? null,
      defaultDir: 'asc',
    },
    { key: 'name', label: 'Name', value: ({ name }) => name, defaultDir: 'asc' },
    { key: 'fitting', label: 'Jobs that fit', value: ({ fitting }) => fitting, defaultDir: 'desc' },
    { key: 'read', label: 'Jobs read', value: ({ read }) => read, defaultDir: 'desc' },
    sortByNames(COUNTRY, NAMES.country),
    sortByNames(FIELD, NAMES.field),
    choiceSort(LAST_LOOK),
  ],
};

export const sourceText = ({ name, url, message, countries, fields }: DigestSource): string =>
  [name, url, message, ...countries, ...fields].join(' ');
