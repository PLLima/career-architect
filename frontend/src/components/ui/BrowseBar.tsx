import { RotateCcw, Search } from 'lucide-react';
import { useId } from 'react';
import {
  hasActiveFilters,
  type AvailableFilter,
  type BrowseState,
  type SortDirection,
} from '../../utils/browse';
import { SelectMenu } from './SelectMenu';
import { SortDirectionButton } from './SortDirectionButton';

interface BrowseBarProps {
  /** Lower-case plural for the "Showing X of Y ..." line, e.g. "experiences". */
  itemNoun: string;
  /** Sort orders to choose from; none hides the sort controls. */
  sorts: { key: string; label: string; defaultDir: SortDirection }[];
  filters: AvailableFilter[];
  state: BrowseState;
  visibleCount: number;
  totalCount: number;
  onChange: (next: BrowseState) => void;
  /** Search text; leave both out when the view has its own search box. */
  query?: string;
  onQueryChange?: (query: string) => void;
}

const LABEL_CLASS = 'block text-[11px] font-medium text-text-muted';

/** Search, filter dropdowns, sort order and result count above a list. */
export function BrowseBar({
  itemNoun,
  sorts,
  filters,
  state,
  visibleCount,
  totalCount,
  onChange,
  query,
  onQueryChange,
}: BrowseBarProps) {
  const baseId = useId();
  const filtersActive = hasActiveFilters(state) || Boolean(query);
  const sortId = `${baseId}-sort`;

  return (
    <div
      data-testid="browse-bar"
      className="@container rounded-xl border border-border-subtle bg-surface-panel p-3"
    >
      <div className="flex flex-wrap items-end gap-2.5">
        {onQueryChange && (
          <div className="w-full space-y-1 @md:w-56">
            <label htmlFor={`${baseId}-search`} className={LABEL_CLASS}>
              Search
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
              />
              <input
                id={`${baseId}-search`}
                type="search"
                value={query ?? ''}
                placeholder={`Search ${itemNoun}`}
                onChange={(event) => onQueryChange(event.target.value)}
                className="h-8 w-full rounded-lg border border-border-subtle bg-surface-base pl-7 pr-2 text-xs text-text-primary outline-none placeholder:text-text-muted focus:border-accent"
              />
            </div>
          </div>
        )}
        {filters.map(({ def, options }) => {
          const id = `${baseId}-filter-${def.key}`;
          return (
            <div key={def.key} className="w-full space-y-1 @md:w-44">
              <label htmlFor={id} className={LABEL_CLASS}>
                {def.label}
              </label>
              <SelectMenu
                id={id}
                value={state.filters[def.key] ?? ''}
                onChange={(value) =>
                  onChange({ ...state, filters: { ...state.filters, [def.key]: value } })
                }
                options={[{ value: '', label: def.allLabel }, ...options]}
              />
            </div>
          );
        })}
        {sorts.length > 0 && (
          <div className="flex w-full items-end gap-2 @md:ml-auto @md:w-auto">
            <div className="min-w-0 flex-1 space-y-1">
              <label htmlFor={sortId} className={LABEL_CLASS}>
                Sort by
              </label>
              <SelectMenu
                id={sortId}
                variant="toolbar"
                className="h-8 w-full @md:w-40"
                value={state.sortBy}
                onChange={(sortBy) => {
                  const def = sorts.find((sort) => sort.key === sortBy);
                  onChange({ ...state, sortBy, sortDir: def?.defaultDir ?? state.sortDir });
                }}
                options={sorts.map((sort) => ({ value: sort.key, label: sort.label }))}
              />
            </div>
            <SortDirectionButton
              direction={state.sortDir}
              onToggle={() =>
                onChange({ ...state, sortDir: state.sortDir === 'asc' ? 'desc' : 'asc' })
              }
            />
          </div>
        )}
      </div>

      <div className="mt-2.5 flex min-h-5 items-center justify-between gap-2 text-[11px] text-text-muted">
        <span role="status" className="cursor-text select-text">
          Showing {visibleCount} of {totalCount} {itemNoun}
        </span>
        {filtersActive && (
          <button
            type="button"
            onClick={() => {
              onChange({ ...state, filters: {} });
              onQueryChange?.('');
            }}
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
