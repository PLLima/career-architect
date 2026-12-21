import { RotateCcw } from 'lucide-react';
import { countOf } from '../../utils/countOf';
import type { ArchiveFilterState } from './archivedDocumentsFilter';
import { SelectMenu } from '../ui/SelectMenu';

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
    <div className="@container rounded-xl border border-border-subtle bg-surface-panel p-3">
      <div
        className={`grid grid-cols-1 items-end gap-2.5 @md:grid-cols-2 @2xl:grid-cols-3 ${
          isResumeTab ? '@4xl:grid-cols-6' : '@4xl:grid-cols-5'
        }`}
      >
        <div className="space-y-1">
          <label
            htmlFor="archive-filter-lang"
            className="block text-[11px] font-medium text-text-muted"
          >
            Language
          </label>
          <SelectMenu
            id="archive-filter-lang"
            value={filters.language}
            onChange={(language) => onUpdate({ language })}
            options={[
              { value: '', label: 'All languages' },
              ...languageOptions.map((lang) => ({ value: lang, label: lang.toUpperCase() })),
            ]}
          />
        </div>

        {isResumeTab && (
          <div className="space-y-1">
            <label
              htmlFor="archive-filter-type"
              className="block text-[11px] font-medium text-text-muted"
            >
              Type
            </label>
            <SelectMenu
              id="archive-filter-type"
              value={filters.templateType}
              onChange={(templateType) => onUpdate({ templateType })}
              options={[{ value: '', label: 'All types' }, ...typeOptions]}
            />
          </div>
        )}

        <div className="space-y-1">
          <label
            htmlFor="archive-filter-company"
            className="block text-[11px] font-medium text-text-muted"
          >
            Company
          </label>
          <SelectMenu
            id="archive-filter-company"
            value={filters.company}
            onChange={(company) => onUpdate({ company })}
            options={[
              { value: '', label: 'All companies' },
              ...companyOptions.map((company) => ({ value: company, label: company })),
            ]}
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="archive-filter-country"
            className="block text-[11px] font-medium text-text-muted"
          >
            Country
          </label>
          <SelectMenu
            id="archive-filter-country"
            value={filters.country}
            onChange={(country) => onUpdate({ country })}
            options={[
              { value: '', label: 'All countries' },
              ...countryOptions.map((country) => ({ value: country, label: country })),
            ]}
          />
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
          Showing {visibleCount} of {countOf(totalCount, isResumeTab ? 'resume' : 'cover letter')}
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
