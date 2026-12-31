import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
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

/** The narrowest a field gets and the room between two, as in the grid below. */
const FIELD_REM = 10.5;
const GAP_REM = 0.625;

/** A filter with more options than this gets a search above them, when it has a name for it. */
const MANY_OPTIONS = 12;

/** How many fields fit on one line; all of them where nothing can be measured. */
function fieldsPerLine(line: HTMLElement): number {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const width = line.getBoundingClientRect().width / rem;
  return width > 0
    ? Math.max(1, Math.floor((width + GAP_REM) / (FIELD_REM + GAP_REM)))
    : Number.POSITIVE_INFINITY;
}

/**
 * Search, filters and result count above a list; its order is chosen in `SortControls`. One
 * line of fields is always shown, and what does not fit on it is under "More filters". A list
 * with nothing to search or filter shows no bar.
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
  const [perLine, setPerLine] = useState(Number.POSITIVE_INFINITY);
  // Emptying the filter that was just used must not take its field away.
  const [lastUsed, setLastUsed] = useState('');
  const fieldsRef = useRef<HTMLDivElement | null>(null);
  const measure = useCallback((fields: HTMLDivElement) => {
    fieldsRef.current = fields;
    const update = () => {
      const next = fieldsPerLine(fields);
      setPerLine(next);
      // Whoever is in a field that no longer fits stays in it.
      const focused = [...fields.children].findIndex((field) =>
        field.contains(document.activeElement),
      );
      if (focused >= next) {
        setShowsMore(true);
      }
    };
    update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(fields);
    return () => observer?.disconnect();
  }, []);
  // The button that clears the filters goes with them, so the keyboard goes on in the first field.
  const isCleared = useRef(false);
  useEffect(() => {
    if (isCleared.current) {
      isCleared.current = false;
      fieldsRef.current?.querySelector<HTMLElement>('input, button')?.focus();
    }
  });

  const count = (
    <>
      Showing {visibleCount.toLocaleString('en-US')} of {totalCount.toLocaleString('en-US')}{' '}
      {itemNoun}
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

  const searchFields = onQueryChange ? 1 : 0;
  const room = Math.max(0, perLine - searchFields);
  const isInUse = ({ def }: AvailableFilter) => Boolean(state.filters[def.key]);
  // What is in use comes first on the line, so that it is out of sight only when the line is full.
  const byNeed = new Set([
    ...filters.filter(({ def }) => def.key === lastUsed),
    ...filters.filter(isInUse),
    ...filters,
  ]);
  const line = [...byNeed].slice(0, room);
  const shown = showsMore ? filters : filters.filter((filter) => line.includes(filter));
  const hiddenInUse = filters.filter(isInUse).length - shown.filter(isInUse).length;
  const isFiltered = hasActiveFilters(state) || Boolean(query);
  // One or two fields do not stretch over the whole width.
  const isShort = filters.length + searchFields <= 2;

  return (
    <div
      data-testid="browse-bar"
      className="@container rounded-xl border border-border-subtle bg-surface-panel p-3"
    >
      <div
        ref={measure}
        className={
          isShort
            ? 'flex flex-wrap gap-2.5 *:min-w-0 *:flex-1 *:basis-40 @md:*:max-w-56'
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
            setLastUsed(def.key);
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
                {...(def.searchLabel &&
                  options.length > MANY_OPTIONS && {
                    ariaLabel: def.label,
                    searchLabel: def.searchLabel,
                  })}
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
                isCleared.current = true;
              }}
              className={SMALL_BUTTON_CLASS}
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              Clear filters
            </button>
          )}
          {filters.length > room && (
            <button
              type="button"
              aria-expanded={showsMore}
              onClick={() => {
                setShowsMore(!showsMore);
                setLastUsed('');
              }}
              className={SMALL_BUTTON_CLASS}
            >
              <SlidersHorizontal aria-hidden="true" className="h-3 w-3" />
              {showsMore ? 'Fewer filters' : 'More filters'}
              {hiddenInUse > 0 && ` (${hiddenInUse} in use)`}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
