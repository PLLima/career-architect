import { RotateCcw } from 'lucide-react';
import type { ArchiveFilterState } from './archivedDocumentsFilter';

const FILTER_CONTROL_CLASS =
  'h-8 w-full rounded-lg border border-border-subtle bg-surface-base px-2 text-xs text-text-primary outline-none focus:border-accent';

interface ArchiveFilterBarProps {
  isResumeTab: boolean;
  filters: ArchiveFilterState;
  languageOptions: string[];
  typeOptions: { value: string; label: string }[];
  companyOptions: string[];
  countryOptions: string[];
  visibleCount: number;
  totalCount: number;
  filtersActive: boolean;
  onUpdate: (patch: Partial<ArchiveFilterState>) => void;
  onReset: () => void;
}

export function ArchiveFilterBar({
  isResumeTab,
  filters,
  languageOptions,
  typeOptions,
  companyOptions,
  countryOptions,
  visibleCount,
  totalCount,
  filtersActive,
  onUpdate,
  onReset,
}: ArchiveFilterBarProps) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface-panel p-3">
      <div
        className={`grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 ${
          isResumeTab ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
        }`}
      >
        <div className="space-y-1">
          <label
            htmlFor="archive-filter-lang"
            className="block text-[11px] font-medium text-text-muted"
          >
            Language
          </label>
          <select
            id="archive-filter-lang"
            value={filters.language}
            onChange={(e) => onUpdate({ language: e.target.value })}
            className={FILTER_CONTROL_CLASS}
          >
            <option value="">All languages</option>
            {languageOptions.map((lang) => (
              <option key={lang} value={lang}>
                {lang.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        {isResumeTab && (
          <div className="space-y-1">
            <label
              htmlFor="archive-filter-type"
              className="block text-[11px] font-medium text-text-muted"
            >
              Type
            </label>
            <select
              id="archive-filter-type"
              value={filters.templateType}
              onChange={(e) => onUpdate({ templateType: e.target.value })}
              className={FILTER_CONTROL_CLASS}
            >
              <option value="">All types</option>
              {typeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1">
          <label
            htmlFor="archive-filter-company"
            className="block text-[11px] font-medium text-text-muted"
          >
            Enterprise
          </label>
          <select
            id="archive-filter-company"
            value={filters.company}
            onChange={(e) => onUpdate({ company: e.target.value })}
            className={FILTER_CONTROL_CLASS}
          >
            <option value="">All enterprises</option>
            {companyOptions.map((company) => (
              <option key={company} value={company}>
                {company}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="archive-filter-country"
            className="block text-[11px] font-medium text-text-muted"
          >
            Country
          </label>
          <select
            id="archive-filter-country"
            value={filters.country}
            onChange={(e) => onUpdate({ country: e.target.value })}
            className={FILTER_CONTROL_CLASS}
          >
            <option value="">All countries</option>
            {countryOptions.map((country) => (
              <option key={country} value={country}>
                {country}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="archive-filter-from"
            className="block text-[11px] font-medium text-text-muted"
          >
            From Date
          </label>
          <input
            id="archive-filter-from"
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onUpdate({ dateFrom: e.target.value })}
            className={`${FILTER_CONTROL_CLASS} font-mono`}
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="archive-filter-to"
            className="block text-[11px] font-medium text-text-muted"
          >
            To Date
          </label>
          <input
            id="archive-filter-to"
            type="date"
            value={filters.dateTo}
            onChange={(e) => onUpdate({ dateTo: e.target.value })}
            className={`${FILTER_CONTROL_CLASS} font-mono`}
          />
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-text-muted">
        <span className="cursor-text select-text">
          Showing {visibleCount} of {totalCount}{' '}
          {isResumeTab ? 'resume(s)' : 'cover letter(s)'}
        </span>
        {filtersActive && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-0.5 font-medium text-text-secondary hover:border-accent hover:text-accent"
          >
            <RotateCcw className="h-3 w-3" />
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
