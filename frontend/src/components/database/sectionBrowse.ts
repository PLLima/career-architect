/**
 * Filters and sort orders for the Career Database section lists. Each
 * section declares only the criteria that make sense for its data; the view
 * renders whatever the active section declares, so adding a criterion is a
 * config change here.
 */
import type { LocalizedString, ProfileLocale, ProfileSectionName } from '../../api/profileTypes';
import {
  choiceSort,
  distinctOptions,
  yesNoFilter,
  type BrowseConfig,
  type FilterDef,
  type SortDef,
  type SortValue,
} from '../../utils/browse';
import { choiceLabel, choiceOptions, levelLabel, outcomeOf } from '../../utils/entryChoices';
import { type RecordFacts, gapsOf } from './entryGaps';
import { findFrameworkSpec, isNativeLanguageLevel } from './languageFrameworks';
import { pickLocalized } from './sectionMeta';

type Item = Record<string, unknown>;

export interface BrowseContext {
  locale: ProfileLocale;
  skillNameById: Map<string, string>;
  record: RecordFacts;
}

type SectionFilterDef = FilterDef<Item, BrowseContext>;
type SectionSortDef = SortDef<Item, BrowseContext>;
type SectionBrowseConfig = BrowseConfig<Item, BrowseContext>;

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

/** How many entries a skill is linked to. */
const usesOf = (item: Item, { record: { usesOfSkill } }: BrowseContext) =>
  usesOfSkill.get(String(item._id))?.length ?? 0;

function issueDates(item: Item): string[] {
  return Array.isArray(item.dateIssued)
    ? item.dateIssued.map((d) => text(d)).filter(Boolean)
    : [];
}

const latestIssue = (item: Item): string => issueDates(item).sort().at(-1) ?? '';

/** Whether an achievement counts as a result, also where that is left to the app. */
const outcome = (item: Item, { locale }: BrowseContext) =>
  outcomeOf(
    record(item, 'metadata').outcome,
    pickLocalized(localized(item, 'awardOrRole'), locale),
  );

function displayOrder(item: Item): number {
  return Number(record(item, 'metadata').displayOrder ?? 0);
}

// ---------------------------------------------------------------------------
// Reusable criteria

function localizedFilter(key: string, label: string, allLabel: string): SectionFilterDef {
  return {
    key,
    label,
    allLabel,
    options: (items, ctx) =>
      distinctOptions(items, (item) => {
        const value = localized(item, key);
        return [
          { value: stableKey(value), label: pickLocalized(value, ctx.locale), lang: ctx.locale },
        ];
      }),
    matches: (item, value) => stableKey(localized(item, key)) === value,
  };
}

function statusFilter(ongoingFlag?: (item: Item) => unknown): SectionFilterDef {
  return {
    key: 'status',
    label: 'Status',
    allLabel: 'All statuses',
    options: (_items, ctx) => choiceOptions('status', ctx.locale),
    matches: (item, value) =>
      isOngoing(item, ongoingFlag?.(item)) === (value === 'ongoing'),
  };
}

const websiteFilter = yesNoFilter<Item, BrowseContext>(
  'website',
  'Website',
  'Any visibility',
  (item) => Boolean(record(item, 'metadata').showOnWebsite),
  'Shown on website',
  'Hidden from website',
);

const websiteSort = choiceSort(websiteFilter);

const portfolioFilter = yesNoFilter<Item, BrowseContext>(
  'active',
  'Portfolio',
  'Any status',
  (item) => Boolean(record(item, 'metadata').isActive),
  'Active',
  'Inactive',
);

/** Whether an entry has all of its texts. Skills have **Usage** instead. */
const completenessFilter = (section: ProfileSectionName) =>
  yesNoFilter<Item, BrowseContext>(
    'gaps',
    'Completeness',
    'Any completeness',
    (item, { record }) => gapsOf(section, item, record).length > 0,
    'Something is missing',
    'Nothing is missing',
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

function standardLabel(standard: string): string {
  return standard === NATIVE_STANDARD
    ? 'Native'
    : (findFrameworkSpec(standard)?.label ?? (standard || 'No standard'));
}

// ---------------------------------------------------------------------------
// Per-section configuration

const educationOngoing = (item: Item) => record(item, 'metadata').ongoing;

export const SECTION_BROWSE_CONFIG: Record<ProfileSectionName, SectionBrowseConfig> = {
  experiences: {
    filters: [
      statusFilter(),
      websiteFilter,
      completenessFilter('experiences'),
      localizedFilter('company', 'Company', 'All companies'),
      skillFilter,
    ],
    sorts: [
      recentSort(),
      startSort,
      localizedSort('title', 'Role title'),
      localizedSort('company', 'Company'),
      choiceSort(statusFilter()),
      websiteSort,
      choiceSort(completenessFilter('experiences')),
      linkedSkillsSort,
    ],
  },
  projects: {
    filters: [
      statusFilter(),
      websiteFilter,
      completenessFilter('projects'),
      skillFilter,
      yearFilter('Start year', startYear),
    ],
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
      choiceSort(statusFilter()),
      websiteSort,
      choiceSort(completenessFilter('projects')),
      linkedSkillsSort,
    ],
  },
  education: {
    filters: [
      {
        key: 'type',
        label: 'Type',
        allLabel: 'All types',
        options: (items, ctx) =>
          distinctOptions(items, (item) =>
            choiceOptions('educationType', ctx.locale, [text(record(item, 'metadata').type)]),
          ),
        matches: (item, value) => text(record(item, 'metadata').type) === value,
      },
      statusFilter(educationOngoing),
      websiteFilter,
      completenessFilter('education'),
      localizedFilter('country', 'Country', 'All countries'),
    ],
    sorts: [
      recentSort(educationOngoing),
      startSort,
      localizedSort('institution', 'Institution'),
      localizedSort('degree', 'Degree / program'),
      textSort('type', 'Type', (item, { locale }) => {
        const type = text(record(item, 'metadata').type);
        return type && choiceLabel('educationType', type, locale);
      }),
      choiceSort(statusFilter(educationOngoing)),
      websiteSort,
      choiceSort(completenessFilter('education')),
      localizedSort('country', 'Country'),
    ],
  },
  skills: {
    filters: [
      {
        key: 'category',
        label: 'Category',
        allLabel: 'All categories',
        options: (items, ctx) =>
          distinctOptions(items, (item) =>
            choiceOptions('skillCategory', ctx.locale, [text(item.category)]),
          ),
        matches: (item, value) => text(item.category) === value,
      },
      {
        key: 'subCategory',
        label: 'Sub-category',
        allLabel: 'All sub-categories',
        options: (items, ctx) =>
          distinctOptions(items, (item) =>
            choiceOptions('skillGroup', ctx.locale, [text(item.subCategory)]).map((option) => ({
              ...option,
              value: option.value.toLowerCase(),
            })),
          ),
        matches: (item, value) => text(item.subCategory).toLowerCase() === value,
      },
      {
        key: 'proficiency',
        label: 'Proficiency',
        allLabel: 'Any level',
        options: (_items, { locale }) =>
          [
            ...[5, 4, 3, 2, 1].map((level) => ({
              value: String(level),
              label: levelLabel(level, locale),
            })),
            { value: 'none', label: choiceLabel('proficiency', '', locale) },
          ].map((option) => ({ ...option, lang: locale })),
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
          (usesOf(item, ctx) > 0) === (value === 'linked'),
      },
    ],
    sorts: [
      displayOrderSort,
      localizedSort('name', 'Name'),
      textSort(
        'category',
        'Category',
        (item, { locale }) =>
          [
            choiceLabel('skillCategory', text(item.category), locale),
            choiceLabel('skillGroup', text(item.subCategory), locale),
          ].join(' '),
      ),
      textSort('subCategory', 'Sub-category', (item, { locale }) => {
        const group = text(item.subCategory);
        return group && choiceLabel('skillGroup', group, locale);
      }),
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
        value: usesOf,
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
              { value: standard || 'none', label: standardLabel(standard) },
            ];
          }),
        matches: (item, value) => (languageStandard(item) || 'none') === value,
      },
    ],
    sorts: [
      displayOrderSort,
      localizedSort('language', 'Language'),
      { key: 'level', label: 'Proficiency', defaultDir: 'desc', value: languageLevelRank },
      textSort('standard', 'Standard', (item) => {
        const standard = languageStandard(item);
        return standard && standardLabel(standard);
      }),
    ],
  },
  focusAreas: {
    filters: [portfolioFilter, completenessFilter('focusAreas')],
    sorts: [
      displayOrderSort,
      localizedSort('title', 'Title'),
      choiceSort(portfolioFilter),
      choiceSort(completenessFilter('focusAreas')),
    ],
  },
  volunteering: {
    filters: [
      statusFilter(),
      websiteFilter,
      completenessFilter('volunteering'),
      localizedFilter('organization', 'Organization', 'All organizations'),
    ],
    sorts: [
      recentSort(),
      startSort,
      localizedSort('roleTitle', 'Role'),
      localizedSort('organization', 'Organization'),
      choiceSort(statusFilter()),
      websiteSort,
      choiceSort(completenessFilter('volunteering')),
    ],
  },
  achievements: {
    filters: [
      {
        key: 'outcome',
        label: 'Outcome',
        allLabel: 'All outcomes',
        options: (_items, ctx) =>
          choiceOptions('outcome', ctx.locale, ['result', 'participation']),
        matches: (item, value, ctx) => outcome(item, ctx) === value,
      },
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
        value: (item) => orNull(latestIssue(item)),
      },
      {
        // As a one-page resume chooses: results first, the latest of each before the others.
        key: 'outcome',
        label: 'Outcome',
        defaultDir: 'desc',
        value: (item, ctx) => `${outcome(item, ctx) === 'result' ? 1 : 0}|${latestIssue(item)}`,
      },
      localizedSort('event', 'Event / award'),
      localizedSort('issuer', 'Issuer'),
      localizedSort('eventType', 'Event type'),
      websiteSort,
    ],
  },
  interests: {
    filters: [websiteFilter, completenessFilter('interests')],
    sorts: [
      displayOrderSort,
      localizedSort('title', 'Title'),
      websiteSort,
      choiceSort(completenessFilter('interests')),
    ],
  },
};
