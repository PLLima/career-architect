import {
  choiceSort,
  distinctOptions,
  yesNoFilter,
  type BrowseConfig,
  type FilterDef,
} from './browse';
import type { LinkedInBlock, LinkedInField } from './linkedinExport';

/** How the LinkedIn blocks are searched, filtered and sorted. */

/** One block with the section it belongs to and its place in LinkedIn's own order. */
export interface LinkedInEntry extends LinkedInBlock {
  sectionLabel: string;
  position: number;
}

export interface LinkedInBrowseContext {
  /** Whether a field still has to be copied (new or changed since the last copy). */
  needsCopy: (entry: LinkedInEntry, field: LinkedInField) => boolean;
}

/** How far a field is over LinkedIn's limit (0 when it fits). */
export function overLimit(field: LinkedInField): number {
  if (!field.limit) {
    return 0;
  }
  const { limit } = field;
  return Math.max(0, ...(field.pills ?? [field.text]).map((text) => text.length - limit));
}

const skillsOf = (entry: LinkedInEntry) => entry.fields.flatMap((field) => field.pills ?? []);
const yearOf = (entry: LinkedInEntry) => entry.date.slice(0, 4);

export function linkedInSearchText(entry: LinkedInEntry): string {
  return [
    entry.sectionLabel,
    entry.title,
    entry.subtitle,
    ...entry.fields.map((field) => field.text),
  ].join(' ');
}

const copyFilter: FilterDef<LinkedInEntry, LinkedInBrowseContext> = {
  key: 'status',
  label: 'Copy status',
  allLabel: 'Any status',
  options: () => [
    { value: 'update', label: 'To update on LinkedIn' },
    { value: 'copied', label: 'Already copied' },
  ],
  matches: (entry, value, { needsCopy }) =>
    entry.fields.some((field) => !field.info && needsCopy(entry, field)) === (value === 'update'),
};

const lengthFilter = yesNoFilter<LinkedInEntry, LinkedInBrowseContext>(
  'limit',
  'Length',
  'Any length',
  (entry) => entry.fields.some((field) => overLimit(field) > 0),
  'Over a limit',
  'Within the limits',
);

export const LINKEDIN_BROWSE_CONFIG: BrowseConfig<LinkedInEntry, LinkedInBrowseContext> = {
  filters: [
    {
      key: 'section',
      label: 'Section',
      allLabel: 'All sections',
      options: (entries) =>
        distinctOptions(entries, ({ sectionLabel }) => [
          { value: sectionLabel, label: sectionLabel },
        ]),
      matches: (entry, value) => entry.sectionLabel === value,
      scope: true,
    },
    copyFilter,
    {
      key: 'organization',
      label: 'Organization',
      allLabel: 'All organizations',
      options: (entries) =>
        distinctOptions(entries, ({ organization }) => [
          { value: organization, label: organization },
        ]),
      matches: (entry, value) => entry.organization === value,
    },
    {
      key: 'skill',
      label: 'Skill',
      allLabel: 'All skills',
      options: (entries) =>
        distinctOptions(entries, (entry) =>
          skillsOf(entry).map((skill) => ({ value: skill, label: skill })),
        ),
      matches: (entry, value) => skillsOf(entry).includes(value),
    },
    {
      key: 'year',
      label: 'Year',
      allLabel: 'All years',
      options: (entries) =>
        distinctOptions(entries, (entry) => [{ value: yearOf(entry), label: yearOf(entry) }]),
      matches: (entry, value) => yearOf(entry) === value,
    },
    lengthFilter,
  ],
  sorts: [
    { key: 'order', label: 'Current first', defaultDir: 'asc', value: ({ position }) => position },
    { key: 'date', label: 'Date', defaultDir: 'desc', value: ({ date }) => date || null },
    { key: 'title', label: 'Title', defaultDir: 'asc', value: ({ title }) => title },
    {
      key: 'section',
      label: 'Section',
      defaultDir: 'asc',
      value: ({ sectionLabel }) => sectionLabel,
    },
    choiceSort(copyFilter),
    {
      key: 'organization',
      label: 'Organization',
      defaultDir: 'asc',
      value: ({ organization }) => organization || null,
    },
    choiceSort(lengthFilter),
  ],
};
