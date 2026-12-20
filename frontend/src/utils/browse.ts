/**
 * Search, filters, sorting and pagination shared by every list of the app.
 * A list declares its criteria in a {@link BrowseConfig}; `useBrowse` holds
 * the state and `BrowseBar` renders whatever the config declares.
 */
export type SortDirection = 'asc' | 'desc';

export interface BrowseOption {
  value: string;
  label: string;
}

export interface FilterDef<T, C> {
  key: string;
  label: string;
  allLabel: string;
  /** Every option; options no item matches are dropped by {@link availableFilters}. */
  options: (items: T[], ctx: C) => BrowseOption[];
  matches: (item: T, value: string, ctx: C) => boolean;
}

/** A sortable value; `null` (missing) always sorts last, whatever the direction. */
export type SortValue = string | number | null;

export interface SortDef<T, C> {
  key: string;
  label: string;
  value: (item: T, ctx: C) => SortValue;
  /** Direction applied when this sort is picked (newest first, A→Z, ...). */
  defaultDir: SortDirection;
}

export interface BrowseConfig<T, C> {
  filters: FilterDef<T, C>[];
  sorts: SortDef<T, C>[];
}

export interface BrowseState {
  filters: Record<string, string>;
  sortBy: string;
  sortDir: SortDirection;
}

export interface AvailableFilter {
  def: { key: string; label: string; allLabel: string };
  options: BrowseOption[];
}

/** Distinct options over `items`, in alphabetical order. */
export function distinctOptions<T>(
  items: T[],
  pick: (item: T) => BrowseOption[],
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

/** A filter between exactly two named states. */
export function yesNoFilter<T, C>(
  key: string,
  label: string,
  allLabel: string,
  read: (item: T) => boolean,
  yes: string,
  no: string,
): FilterDef<T, C> {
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

export function defaultState<T, C>(config: BrowseConfig<T, C>): BrowseState {
  const [firstSort] = config.sorts;
  return { filters: {}, sortBy: firstSort.key, sortDir: firstSort.defaultDir };
}

export function hasActiveFilters(state: BrowseState): boolean {
  return Object.values(state.filters).some(Boolean);
}

/**
 * Filters worth showing for these items: options that match at least one
 * item, and only filters that can actually narrow the list (two or more
 * options) or are already in use.
 */
export function availableFilters<T, C>(
  config: BrowseConfig<T, C>,
  items: T[],
  state: BrowseState,
  ctx: C,
): AvailableFilter[] {
  return config.filters.flatMap((def) => {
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

/** Apply the filters and sort; ties keep the original order. */
export function browseItems<T, C>(
  config: BrowseConfig<T, C>,
  items: T[],
  state: BrowseState,
  ctx: C,
): T[] {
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

/** True when every word of `query` appears in `text`, ignoring case and accents. */
export function matchesSearch(text: string, query: string): boolean {
  const fold = (value: string) =>
    value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  const haystack = fold(text);
  return fold(query)
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}
