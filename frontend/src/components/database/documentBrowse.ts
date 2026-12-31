import type { ArchivedDocument } from '../../api/profileTypes';
import { STATUS_KEYS, keyOf, situationOf, statusLabel, statusOf } from '../../utils/applicationStatus';
import { type BrowseConfig, type BrowseOption, dayFilters, distinctOptions } from '../../utils/browse';
import { formatEnumLabel } from '../../utils/careerRichText';
import { languageName } from '../../utils/languageNames';
import { localIsoDate } from '../../utils/localTime';
import type { Tone } from '../ui/tones';

const PLACEHOLDER_TOKENS = new Set(['', 'none', 'n/a', 'unknown-company', 'unknown-country']);
const NO_APPLICATION = 'none';

/** A stored name, or "" when it only says that there is none. */
export function cleanName(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  return PLACEHOLDER_TOKENS.has(text.toLowerCase()) ? '' : text;
}

/** The service names every document as one of the five types. */
export const documentType = (doc: ArchivedDocument): string => formatEnumLabel(doc.template_used);

export const documentDay = (doc: ArchivedDocument): string => localIsoDate(doc.generated_at ?? '');

export const documentTitle = (doc: ArchivedDocument): string =>
  doc.target_role || 'Untitled Document';

/** Whose turn it is with the applications of a document: yours, as soon as it is in one. */
export function documentTone({ applications }: ArchivedDocument): Tone {
  const situations = new Set(applications.map(situationOf));
  return situations.has('mine') ? 'yours' : situations.has('theirs') ? 'theirs' : 'neutral';
}

/** The text a search looks in. */
export const documentText = (doc: ArchivedDocument): string =>
  [
    doc.target_role,
    cleanName(doc.target_company),
    cleanName(doc.target_country),
    documentDay(doc),
    documentType(doc),
    doc.target_language && languageName(doc.target_language),
    ...doc.applications.map((application) => statusLabel(application)),
  ].join(' ');

const named = (label: string): BrowseOption[] => [{ value: label, label }];

export const DOCUMENT_BROWSE: BrowseConfig<ArchivedDocument, null> = {
  filters: [
    {
      key: 'type',
      label: 'Type',
      allLabel: 'All types',
      options: (docs) => distinctOptions(docs, (doc) => named(documentType(doc))),
      matches: (doc, value) => documentType(doc) === value,
    },
    {
      key: 'application',
      label: 'Application status',
      allLabel: 'All statuses',
      options: () => [
        ...STATUS_KEYS.map((key) => ({ value: key, label: statusLabel(statusOf(key)) })),
        { value: NO_APPLICATION, label: 'No application' },
      ],
      matches: ({ applications }, value) =>
        value === NO_APPLICATION
          ? applications.length === 0
          : applications.some((application) => keyOf(application) === value),
    },
    {
      key: 'language',
      label: 'Language',
      allLabel: 'All languages',
      options: (docs) =>
        distinctOptions(docs, ({ target_language: code }) => [
          { value: code.toLowerCase(), label: languageName(code) },
        ]),
      matches: (doc, value) => doc.target_language.toLowerCase() === value,
    },
    {
      key: 'company',
      label: 'Company',
      allLabel: 'All companies',
      options: (docs) => distinctOptions(docs, (doc) => named(cleanName(doc.target_company))),
      matches: (doc, value) => cleanName(doc.target_company) === value,
    },
    {
      key: 'country',
      label: 'Country',
      allLabel: 'All countries',
      options: (docs) => distinctOptions(docs, (doc) => named(cleanName(doc.target_country))),
      matches: (doc, value) => cleanName(doc.target_country) === value,
    },
    ...dayFilters<ArchivedDocument, null>(
      { from: 'Saved from', until: 'Saved until' },
      documentDay,
    ),
  ],
  sorts: [
    { key: 'date', label: 'Date', value: (doc) => doc.generated_at || null, defaultDir: 'desc' },
    { key: 'title', label: 'Title', value: (doc) => doc.target_role || null, defaultDir: 'asc' },
    { key: 'type', label: 'Type', value: documentType, defaultDir: 'asc' },
    {
      // The furthest first, also of a document that several employers got.
      key: 'application',
      label: 'Application status',
      value: ({ applications }) =>
        applications.length > 0
          ? Math.max(...applications.map((application) => STATUS_KEYS.indexOf(keyOf(application))))
          : null,
      defaultDir: 'desc',
    },
    {
      key: 'language',
      label: 'Language',
      value: (doc) => doc.target_language && languageName(doc.target_language),
      defaultDir: 'asc',
    },
    {
      key: 'company',
      label: 'Company',
      value: (doc) => cleanName(doc.target_company) || null,
      defaultDir: 'asc',
    },
    {
      key: 'country',
      label: 'Country',
      value: (doc) => cleanName(doc.target_country) || null,
      defaultDir: 'asc',
    },
  ],
};
