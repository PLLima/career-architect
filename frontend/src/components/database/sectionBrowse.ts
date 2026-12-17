/**
 * Filters and sort orders for the Career Database section lists. Each
 * section declares only the criteria that make sense for its data; the view
 * renders whatever the active section declares, so adding a criterion is a
 * config change here.
 */
import type { LocalizedString, ProfileSectionName } from '../../api/profileTypes';
import { formatEnumLabel } from '../../utils/careerRichText';
import type { SortDirection } from './archivedDocumentsFilter';
import { findFrameworkSpec, isNativeLanguageLevel } from './languageFrameworks';
import { pickLocalized } from './sectionMeta';

type Item = Record<string, unknown>;

export interface BrowseContext {
  locale: string;
  skillNameById: Map<string, string>;
  skillUsageCountById: Map<string, number>;
}

export interface BrowseOption {
  value: string;
  label: string;
}

export interface SectionFilterDef {
  key: string;
  label: string;
  allLabel: string;
  /** Every option; options no item matches are dropped by {@link getAvailableFilters}. */
  options: (items: Item[], ctx: BrowseContext) => BrowseOption[];
  matches: (item: Item, value: string, ctx: BrowseContext) => boolean;
}

/** A sortable value; `null` (missing) always sorts last, whatever the direction. */
type SortValue = string | number | null;

export interface SectionSortDef {
  key: string;
  label: string;
  value: (item: Item, ctx: BrowseContext) => SortValue;
  /** Direction applied when this sort is picked (newest first, A→Z, ...). */
  defaultDir: SortDirection;
}

export interface SectionBrowseConfig {
  filters: SectionFilterDef[];
  sorts: SectionSortDef[];
}

export interface SectionBrowseState {
  filters: Record<string, string>;
  sortBy: string;
  sortDir: SortDirection;
}

export interface AvailableFilter {
  def: SectionFilterDef;
  options: BrowseOption[];
}

// ---------------------------------------------------------------------------
// Field accessors

function record(item: Item, key: string): Item {
  const value = item[key];
  return value && typeof value === 'object' ? (value as Item) : {};
}

function localized(item: Item, key: string): LocalizedString | undefined {
  const value = item[key];
  return value && typeof value === 'object' ? (value as LocalizedString) : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function orNull(value: string): string | null {
  return value || null;
}

/** Locale-independent key, so a selected filter survives switching the preview language. */
function stableKey(value: LocalizedString | undefined): string {
  return pickLocalized(value, 'en').toLowerCase();
}

function startDate(item: Item): string {
  return text(record(item, 'timeline').startDate);
}

function endDate(item: Item): string {
  return text(record(item, 'timeline').endDate);
}

function isOngoing(item: Item, flag?: unknown): boolean {
  return typeof flag === 'boolean' ? flag : !endDate(item);
}

/** "Most recent": ongoing entries first, then by end (or start) month. */
function recencyValue(item: Item, ongoing: boolean): SortValue {
  if (ongoing) {
    return `9999-12|${startDate(item)}`;
  }
  return orNull(endDate(item) || startDate(item));
}

function techRefs(item: Item): string[] {
  return Array.isArray(item.techStackRefs) ? item.techStackRefs.map(String) : [];
}

function issueDates(item: Item): string[] {
  return Array.isArray(item.dateIssued)
    ? item.dateIssued.map((d) => text(d)).filter(Boolean)
    : [];
}

function displayOrder(item: Item): number {
  return Number(record(item, 'metadata').displayOrder ?? 0);
}

// ---------------------------------------------------------------------------
// Reusable criteria

function distinctOptions(
  items: Item[],
  pick: (item: Item) => BrowseOption[],
): BrowseOption[] {
  const byValue = new Map<string, string>();
  for (const item of items) {
    for (const option of pick(item)) {
      if (option.value && !byValue.has(option.value)) {
        byValue.set(option.value, option.label);
      }
    }
  }
  return [...byValue]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => compareText(a.label, b.label));
}

function localizedFilter(key: string, label: string, allLabel: string): SectionFilterDef {
  return {
    key,
    label,
    allLabel,
    options: (items, ctx) =>
      distinctOptions(items, (item) => {
        const value = localized(item, key);
        return [{ value: stableKey(value), label: pickLocalized(value, ctx.locale) }];
      }),
    matches: (item, value) => stableKey(localized(item, key)) === value,
  };
}

function statusFilter(ongoingFlag?: (item: Item) => unknown): SectionFilterDef {
  return {
    key: 'status',
    label: 'Status',
    allLabel: 'All statuses',
    options: () => [
      { value: 'ongoing', label: 'Ongoing' },
      { value: 'completed', label: 'Completed' },
    ],
    matches: (item, value) =>
      isOngoing(item, ongoingFlag?.(item)) === (value === 'ongoing'),
  };
}

function booleanFilter(
  key: string,
  label: string,
  allLabel: string,
  read: (item: Item) => boolean,
  yes: string,
  no: string,
): SectionFilterDef {
  return {
    key,
    label,
    allLabel,
    options: () => [
      { value: 'yes', label: yes },
      { value: 'no', label: no },
    ],
    matches: (item, value) => read(item) === (value === 'yes'),
  };
}

const websiteFilter = booleanFilter(
  'website',
  'Website',
  'Any visibility',
  (item) => Boolean(record(item, 'metadata').showOnWebsite),
  'Shown on website',
  'Hidden from website',
);

const skillFilter: SectionFilterDef = {
  key: 'skill',
  label: 'Linked skill',
  allLabel: 'Any skill',
  options: (items, ctx) =>
    distinctOptions(items, (item) =>
      techRefs(item).map((id) => ({ value: id, label: ctx.skillNameById.get(id) ?? id })),
    ),
  matches: (item, value) => techRefs(item).includes(value),
};

function yearFilter(label: string, years: (item: Item) => string[]): SectionFilterDef {
  return {
    key: 'year',
    label,
    allLabel: 'All years',
    options: (items) =>
      distinctOptions(items, (item) =>
        years(item).map((year) => ({ value: year, label: year })),
      ).reverse(),
    matches: (item, value) => years(item).includes(value),
  };
}

const startYear = (item: Item) => {
  const year = startDate(item).slice(0, 4);
  return year ? [year] : [];
};

function textSort(
  key: string,
  label: string,
  read: (item: Item, ctx: BrowseContext) => string,
): SectionSortDef {
  return { key, label, defaultDir: 'asc', value: (item, ctx) => orNull(read(item, ctx)) };
}

function localizedSort(key: string, label: string, field = key): SectionSortDef {
  return textSort(key, label, (item, ctx) => pickLocalized(localized(item, field), ctx.locale));
}

const displayOrderSort: SectionSortDef = {
  key: 'order',
  label: 'Display order',
  defaultDir: 'asc',
  value: displayOrder,
};

const startSort: SectionSortDef = {
  key: 'start',
  label: 'Start date',
  defaultDir: 'desc',
  value: (item) => orNull(startDate(item)),
};

function recentSort(ongoingFlag?: (item: Item) => unknown): SectionSortDef {
  return {
    key: 'recent',
    label: 'Most recent',
    defaultDir: 'desc',
    value: (item) => recencyValue(item, isOngoing(item, ongoingFlag?.(item))),
  };
}

const linkedSkillsSort: SectionSortDef = {
  key: 'skills',
  label: 'Linked skills',
  defaultDir: 'desc',
  value: (item) => techRefs(item).length,
};

/** Native first, then each standard's levels from highest to lowest. */
function languageLevelRank(item: Item): number | null {
  const level = localized(item, 'level');
  if (isNativeLanguageLevel(level)) {
    return 2;
  }
  const spec = findFrameworkSpec(text(item.frameworkOrStandard));
  const combined = Object.values(level ?? {}).join(' ').toLowerCase();
  const index = spec?.levels.findIndex((opt) => combined.includes(opt.code.toLowerCase())) ?? -1;
  return spec && index >= 0 ? (spec.levels.length - index) / spec.levels.length : null;
}

const NATIVE_STANDARD = '__native__';

function languageStandard(item: Item): string {
  return isNativeLanguageLevel(localized(item, 'level'))
    ? NATIVE_STANDARD
    : text(item.frameworkOrStandard).toUpperCase();
}

// ---------------------------------------------------------------------------
// Per-section configuration

const educationOngoing = (item: Item) => record(item, 'metadata').ongoing;

export const SECTION_BROWSE_CONFIG: Record<ProfileSectionName, SectionBrowseConfig> = {
  experiences: {
    filters: [
      statusFilter(),
      websiteFilter,
      localizedFilter('company', 'Company', 'All companies'),
      skillFilter,
    ],
    sorts: [
      recentSort(),
      startSort,
      localizedSort('title', 'Role title'),
      localizedSort('company', 'Company'),
      linkedSkillsSort,
    ],
  },
  projects: {
    filters: [statusFilter(), websiteFilter, skillFilter, yearFilter('Start year', startYear)],
    sorts: [
      {
        key: 'priority',
        label: 'Priority score',
        defaultDir: 'desc',
        value: (item) => Number(record(item, 'metadata').priorityScore ?? 0),
      },
      recentSort(),
      startSort,
      localizedSort('name', 'Name'),
      linkedSkillsSort,
    ],
  },
  education: {
    filters: [
      {
        key: 'type',
        label: 'Type',
        allLabel: 'All types',
        options: (items) =>
          distinctOptions(items, (item) => {
            const type = text(record(item, 'metadata').type);
            return [{ value: type, label: formatEnumLabel(type) }];
          }),
        matches: (item, value) => text(record(item, 'metadata').type) === value,
      },
      statusFilter(educationOngoing),
      websiteFilter,
      localizedFilter('country', 'Country', 'All countries'),
    ],
    sorts: [
      recentSort(educationOngoing),
      startSort,
      localizedSort('institution', 'Institution'),
      localizedSort('degree', 'Degree / program'),
    ],
  },
  skills: {
    filters: [
      {
        key: 'category',
        label: 'Category',
        allLabel: 'All categories',
        options: (items) =>
          distinctOptions(items, (item) => {
            const category = text(item.category);
            return [{ value: category, label: formatEnumLabel(category) }];
          }),
        matches: (item, value) => text(item.category) === value,
      },
      {
        key: 'subCategory',
        label: 'Sub-category',
        allLabel: 'All sub-categories',
        options: (items) =>
          distinctOptions(items, (item) => {
            const sub = text(item.subCategory);
            return [{ value: sub.toLowerCase(), label: sub }];
          }),
        matches: (item, value) => text(item.subCategory).toLowerCase() === value,
      },
      {
        key: 'proficiency',
        label: 'Proficiency',
        allLabel: 'Any level',
        options: () => [
          ...[5, 4, 3, 2, 1].map((level) => ({ value: String(level), label: `Level ${level}/5` })),
          { value: 'none', label: 'Not set' },
        ],
        matches: (item, value) =>
          value === 'none' ? !item.proficiencyLevel : String(item.proficiencyLevel) === value,
      },
      {
        key: 'usage',
        label: 'Usage',
        allLabel: 'Any usage',
        options: () => [
          { value: 'linked', label: 'Linked to entries' },
          { value: 'unused', label: 'Not linked yet' },
        ],
        matches: (item, value, ctx) =>
          ((ctx.skillUsageCountById.get(String(item._id)) ?? 0) > 0) === (value === 'linked'),
      },
    ],
    sorts: [
      displayOrderSort,
      localizedSort('name', 'Name'),
      textSort(
        'category',
        'Category',
        (item) => `${formatEnumLabel(text(item.category))} ${text(item.subCategory)}`,
      ),
      {
        key: 'proficiency',
        label: 'Proficiency',
        defaultDir: 'desc',
        value: (item) => (item.proficiencyLevel ? Number(item.proficiencyLevel) : null),
      },
      {
        key: 'usage',
        label: 'Times linked',
        defaultDir: 'desc',
        value: (item, ctx) => ctx.skillUsageCountById.get(String(item._id)) ?? 0,
      },
    ],
  },
  languages: {
    filters: [
      {
        key: 'standard',
        label: 'Standard',
        allLabel: 'All standards',
        options: (items) =>
          distinctOptions(items, (item) => {
            const standard = languageStandard(item);
            return [
              {
                value: standard || 'none',
                label:
                  standard === NATIVE_STANDARD
                    ? 'Native'
                    : (findFrameworkSpec(standard)?.label ?? (standard || 'No standard')),
              },
            ];
          }),
        matches: (item, value) => (languageStandard(item) || 'none') === value,
      },
    ],
    sorts: [
      displayOrderSort,
      localizedSort('language', 'Language'),
      { key: 'level', label: 'Proficiency', defaultDir: 'desc', value: languageLevelRank },
    ],
  },
  focusAreas: {
    filters: [
      booleanFilter(
        'active',
        'Portfolio',
        'Any status',
        (item) => Boolean(record(item, 'metadata').isActive),
        'Active',
        'Inactive',
      ),
    ],
    sorts: [displayOrderSort, localizedSort('title', 'Title')],
  },
  volunteering: {
    filters: [
      statusFilter(),
      websiteFilter,
      localizedFilter('organization', 'Organization', 'All organizations'),
    ],
    sorts: [
      recentSort(),
      startSort,
      localizedSort('roleTitle', 'Role'),
      localizedSort('organization', 'Organization'),
    ],
  },
  achievements: {
    filters: [
      localizedFilter('eventType', 'Event type', 'All event types'),
      yearFilter('Year', (item) => [...new Set(issueDates(item).map((d) => d.slice(0, 4)))]),
      websiteFilter,
      localizedFilter('issuer', 'Issuer', 'All issuers'),
    ],
    sorts: [
      {
        key: 'date',
        label: 'Most recent',
        defaultDir: 'desc',
        value: (item) => orNull(issueDates(item).sort().at(-1) ?? ''),
      },
      localizedSort('event', 'Event / award'),
      localizedSort('issuer', 'Issuer'),
      localizedSort('eventType', 'Event type'),
    ],
  },
  interests: {
    filters: [websiteFilter],
    sorts: [displayOrderSort, localizedSort('title', 'Title')],
  },
};

// ---------------------------------------------------------------------------
// Operations

export function defaultBrowseState(section: ProfileSectionName): SectionBrowseState {
  const [firstSort] = SECTION_BROWSE_CONFIG[section].sorts;
  return { filters: {}, sortBy: firstSort.key, sortDir: firstSort.defaultDir };
}

export function hasActiveBrowseFilters(state: SectionBrowseState): boolean {
  return Object.values(state.filters).some(Boolean);
}

/**
 * Filters worth showing for these items: options that match at least one
 * item, and only filters that can actually narrow the list (two or more
 * options) or are already in use.
 */
export function getAvailableFilters(
  section: ProfileSectionName,
  items: Item[],
  state: SectionBrowseState,
  ctx: BrowseContext,
): AvailableFilter[] {
  return SECTION_BROWSE_CONFIG[section].filters.flatMap((def) => {
    const options = def
      .options(items, ctx)
      .filter((option) => items.some((item) => def.matches(item, option.value, ctx)));
    const active = Boolean(state.filters[def.key]);
    return options.length >= 2 || active ? [{ def, options }] : [];
  });
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
}

function compareValues(a: SortValue, b: SortValue, dir: SortDirection): number {
  if (a === null || b === null) {
    return a === b ? 0 : a === null ? 1 : -1;
  }
  const order =
    typeof a === 'number' && typeof b === 'number' ? a - b : compareText(String(a), String(b));
  return dir === 'asc' ? order : -order;
}

/** Apply the section's filters and sort; ties keep the stored order. */
export function browseSectionItems(
  section: ProfileSectionName,
  items: Item[],
  state: SectionBrowseState,
  ctx: BrowseContext,
): Item[] {
  const config = SECTION_BROWSE_CONFIG[section];
  const filtered = items.filter((item) =>
    config.filters.every((def) => {
      const value = state.filters[def.key];
      return !value || def.matches(item, value, ctx);
    }),
  );
  const sort = config.sorts.find((def) => def.key === state.sortBy) ?? config.sorts[0];
  return filtered
    .map((item) => ({ item, key: sort.value(item, ctx) }))
    .sort((a, b) => compareValues(a.key, b.key, state.sortDir))
    .map(({ item }) => item);
}
