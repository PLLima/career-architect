import type { ArchivedDocument } from '../../api/profileTypes';
import type { SortDirection } from '../../utils/browse';
import {
  formatEnumLabel,
  normalizeTemplateKey,
} from '../../utils/careerRichText';
import { localIsoDate } from '../../utils/localTime';

export type ArchiveSortField =
  | 'date'
  | 'language'
  | 'type'
  | 'company'
  | 'country';

export interface ArchiveFilterState {
  language: string;
  templateType: string;
  company: string;
  country: string;
  dateFrom: string;
  dateTo: string;
  sortBy: ArchiveSortField;
  sortDir: SortDirection;
}

export const DEFAULT_ARCHIVE_FILTERS: ArchiveFilterState = {
  language: '',
  templateType: '',
  company: '',
  country: '',
  dateFrom: '',
  dateTo: '',
  sortBy: 'date',
  sortDir: 'desc',
};

const PLACEHOLDER_TOKENS = new Set([
  '',
  'none',
  'n/a',
  'unknown-company',
  'unknown-country',
]);

export function cleanArchiveField(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (PLACEHOLDER_TOKENS.has(trimmed.toLowerCase())) {
    return '';
  }
  return trimmed;
}

export function getDocumentTypeKey(doc: ArchivedDocument): string {
  return normalizeTemplateKey(doc.template_used);
}

export function getDocumentTypeLabel(doc: ArchivedDocument): string {
  if (doc.collection === 'coverLetters') {
    return 'Cover Letter';
  }
  const key = getDocumentTypeKey(doc);
  return formatEnumLabel(key || doc.template_used);
}

export function getDocumentIsoDate(doc: ArchivedDocument): string {
  return localIsoDate(doc.generated_at ?? '');
}

export function collectDistinctValues(
  docs: ArchivedDocument[],
  selector: (doc: ArchivedDocument) => string,
): string[] {
  const values = new Set<string>();
  for (const doc of docs) {
    const val = selector(doc).trim();
    if (val) {
      values.add(val);
    }
  }
  return Array.from(values).sort((a, b) => a.localeCompare(b));
}

export const RESUME_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: 'master_cv', label: 'Master CV' },
  { value: 'generalist_online_resume', label: 'Generalist Online Resume' },
  { value: 'targeted_resume', label: 'Targeted ATS Resume' },
  { value: 'networking_resume', label: 'Networking Handout' },
];

export function filterAndSortArchivedDocuments(
  docs: ArchivedDocument[],
  filters: ArchiveFilterState,
  includeTypeFilter: boolean,
): ArchivedDocument[] {
  const filtered = docs.filter((doc) => {
    if (
      filters.language &&
      doc.target_language.trim().toLowerCase() !==
        filters.language.toLowerCase()
    ) {
      return false;
    }
    if (
      includeTypeFilter &&
      filters.templateType &&
      getDocumentTypeKey(doc) !== filters.templateType
    ) {
      return false;
    }
    if (
      filters.company &&
      cleanArchiveField(doc.target_company).toLowerCase() !==
        filters.company.toLowerCase()
    ) {
      return false;
    }
    if (
      filters.country &&
      cleanArchiveField(doc.target_country).toLowerCase() !==
        filters.country.toLowerCase()
    ) {
      return false;
    }
    const isoDate = getDocumentIsoDate(doc);
    if (filters.dateFrom && (!isoDate || isoDate < filters.dateFrom)) {
      return false;
    }
    if (filters.dateTo && (!isoDate || isoDate > filters.dateTo)) {
      return false;
    }
    return true;
  });

  const factor = filters.sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (filters.sortBy) {
      case 'date':
        cmp = (a.generated_at || '').localeCompare(b.generated_at || '');
        break;
      case 'language':
        cmp = (a.target_language || '').localeCompare(b.target_language || '');
        break;
      case 'type':
        cmp = getDocumentTypeLabel(a).localeCompare(getDocumentTypeLabel(b));
        break;
      case 'company':
        cmp = cleanArchiveField(a.target_company).localeCompare(
          cleanArchiveField(b.target_company),
        );
        break;
      case 'country':
        cmp = cleanArchiveField(a.target_country).localeCompare(
          cleanArchiveField(b.target_country),
        );
        break;
    }
    if (cmp !== 0) {
      return cmp * factor;
    }
    return (b.generated_at || '').localeCompare(a.generated_at || '');
  });
}

export function hasActiveArchiveFilters(
  filters: ArchiveFilterState,
  includeTypeFilter: boolean,
): boolean {
  return Boolean(
    filters.language ||
      (includeTypeFilter && filters.templateType) ||
      filters.company ||
      filters.country ||
      filters.dateFrom ||
      filters.dateTo,
  );
}
