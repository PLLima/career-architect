import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { useId, useState } from 'react';
import { type AvailableFilter, type BrowseState, hasActiveFilters } from '../../utils/browse';
import { DayField } from './DayField';
import { SelectMenu } from './SelectMenu';

interface BrowseBarProps {
  /** Lower-case plural for the "Showing X of Y ..." line, e.g. "experiences". */
  itemNoun: string;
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
const SMALL_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-0.5 font-medium text-text-secondary hover:border-accent hover:text-accent';

/**
 * Search, filters and result count above a list; its order is chosen in `SortControls`. A
 * list with nothing to search or filter shows no bar.
 */
export function BrowseBar({
  itemNoun,
  filters,
  state,
  visibleCount,
  totalCount,
  onChange,
  query,
  onQueryChange,
}: BrowseBarProps) {
  const baseId = useId();
  const [showsMore, setShowsMore] = useState(false);
  const count = (
    <>
      Showing {visibleCount} of {totalCount} {itemNoun}
    </>
  );
  if (filters.length === 0 && !onQueryChange) {
    // The title says how many there are; a search elsewhere is still announced.
    return (
      <p role="status" className="sr-only">
        {count}
      </p>
    );
  }

  const more = filters.filter(({ def }) => def.isMore);
  // A filter in use is never out of sight.
  const shown = filters.filter(({ def }) => !def.isMore || showsMore || state.filters[def.key]);
  const isFiltered = hasActiveFilters(state) || Boolean(query);
  // A few fields share one row with the count instead of stretching over the whole width.
  const isShort = shown.length + (onQueryChange ? 1 : 0) <= 2;

  return (
    <div
      data-testid="browse-bar"
      className="@container rounded-xl border border-border-subtle bg-surface-panel p-3"
    >
      <div className={isShort ? 'flex flex-wrap items-end justify-between gap-x-4' : ''}>
        <div
          className={
            isShort
              ? 'flex min-w-0 flex-1 basis-60 flex-wrap gap-2.5 *:min-w-0 *:flex-1 *:basis-40 @md:*:max-w-56'
              : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] items-start gap-2.5'
          }
        >
          {onQueryChange && (
            <div className="space-y-1">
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
          {shown.map(({ def, options }) => {
            const id = `${baseId}-filter-${def.key}`;
            const value = state.filters[def.key] ?? '';
            const choose = (next: string) => {
              if (def.isMore) {
                // Emptying it must not take the field away.
                setShowsMore(true);
              }
              onChange({ ...state, filters: { ...state.filters, [def.key]: next } });
            };
            return options ? (
              <div key={def.key} className="space-y-1">
                <label htmlFor={id} className={LABEL_CLASS}>
                  {def.label}
                </label>
                <SelectMenu
                  id={id}
                  value={value}
                  onChange={choose}
                  options={[{ value: '', label: def.allLabel }, ...options]}
                />
              </div>
            ) : (
              <DayField
                key={def.key}
                label={def.label}
                labelClass={LABEL_CLASS}
                calendarLabel={`Choose a day: ${def.label}`}
                value={value}
                onChange={choose}
              />
            );
          })}
        </div>

        <div className="mt-2.5 flex min-h-5 flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
          <span role="status" className="cursor-text select-text">
            {count}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  onChange({ ...state, filters: {} });
                  onQueryChange?.('');
                }}
                className={SMALL_BUTTON_CLASS}
              >
                <RotateCcw aria-hidden="true" className="h-3 w-3" />
                Clear filters
              </button>
            )}
            {more.length > 0 && (
              <button
                type="button"
                aria-expanded={showsMore}
                onClick={() => setShowsMore(!showsMore)}
                className={SMALL_BUTTON_CLASS}
              >
                <SlidersHorizontal aria-hidden="true" className="h-3 w-3" />
                {showsMore ? 'Fewer filters' : 'More filters'}
              </button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
