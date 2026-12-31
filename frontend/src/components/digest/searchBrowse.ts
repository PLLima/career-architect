import {
  AppWindow,
  Ban,
  FileQuestion,
  LogIn,
  type LucideIcon,
} from 'lucide-react';
import type { SearchSite, WhyClosed } from '../../api/digestTypes';
import {
  type BrowseConfig,
  type FilterDef,
  choiceSort,
  yesNoFilter,
} from '../../utils/browse';
import { optionsOf } from '../applications/applicationMeta';
import { byNames, sortByNames } from './nameFilters';
import type { SectorNames } from './sectorNames';

/** Why the app does not read a site itself. */
export const WHY_CLOSED: Record<WhyClosed, { label: string; icon: LucideIcon }> = {
  closed: { label: 'Lets no program read it', icon: Ban },
  browser_only: { label: 'Opens only in a browser', icon: AppWindow },
  account: { label: 'Needs an account', icon: LogIn },
  unread: { label: 'Cannot be read yet', icon: FileQuestion },
};

/** The parts of the sites, each a tile above them. "" are those that fit. */
export type SitePart = '' | 'all';
export const SITE_PARTS: Record<SitePart, string> = {
  '': 'Fit what you look for',
  all: 'All sites',
};

/** The filter that tiles above the sites show, instead of a menu. */
export const SITE_PART_FILTER = 'part';
export const SITE_SECTOR_SORT = 'sector';

const NAMES = {
  sector: ({ sectors: keys }: SearchSite, sectors: SectorNames) =>
    keys.map((key) => sectors.get(key)?.name ?? key),
  field: ({ fields }: SearchSite) => (fields.length > 0 ? fields : ['Every field']),
  country: ({ countries }: SearchSite) => (countries.length > 0 ? countries : ['Worldwide']),
};
const SECTOR = byNames(SITE_SECTOR_SORT, 'Sector', 'All sectors', NAMES.sector, 'Search sectors');
const FIELD = byNames<SearchSite, SectorNames>(
  'field',
  'Field',
  'All fields',
  NAMES.field,
  'Search fields',
);
const COUNTRY = byNames<SearchSite, SectorNames>(
  'country',
  'Country',
  'All countries',
  NAMES.country,
  'Search countries',
);
const KIND: FilterDef<SearchSite, SectorNames> = {
  key: 'kind',
  label: 'Kind of site',
  allLabel: 'All kinds',
  options: () => [
    { value: 'job_site', label: 'Job sites' },
    { value: 'employer', label: 'Employers' },
  ],
  matches: ({ kind }, value) => kind === value,
};
const WHY: FilterDef<SearchSite, SectorNames> = {
  key: 'why',
  label: 'Why it is here',
  allLabel: 'All reasons',
  options: () =>
    (Object.keys(WHY_CLOSED) as WhyClosed[]).map((value) => ({
      value,
      label: WHY_CLOSED[value].label,
    })),
  matches: ({ why }, value) => why === value,
};
const TRIED = yesNoFilter<SearchSite, SectorNames>(
  'tried',
  'Address',
  'Tried or not',
  ({ is_tried: isTried }) => isTried,
  'Tried',
  'Never tried',
);

export const SITE_BROWSE: BrowseConfig<SearchSite, SectorNames> = {
  filters: [
    {
      key: SITE_PART_FILTER,
      label: 'Part of the sites',
      allLabel: SITE_PARTS[''],
      scope: true,
      unset: ({ is_wanted: isWanted }) => isWanted,
      options: () => optionsOf(SITE_PARTS).filter(({ value }) => value),
      matches: () => true,
    },
    KIND,
    COUNTRY,
    FIELD,
    SECTOR,
    WHY,
    TRIED,
  ],
  sorts: [
    {
      key: SITE_SECTOR_SORT,
      label: SECTOR.label,
      // A site for every sector comes first: it has the most jobs.
      value: ({ sectors: [first] }, sectors) =>
        first === undefined ? -1 : (sectors.get(first)?.at ?? null),
      defaultDir: 'asc',
    },
    { key: 'name', label: 'Name', value: ({ name }) => name, defaultDir: 'asc' },
    choiceSort(KIND),
    sortByNames(COUNTRY, NAMES.country),
    sortByNames(FIELD, NAMES.field),
    choiceSort(WHY),
    choiceSort(TRIED),
  ],
};

export const siteText = ({ name, countries, fields, searches, note }: SearchSite): string =>
  [name, ...countries, ...fields, ...searches.map(({ label }) => label), note].join(' ');
