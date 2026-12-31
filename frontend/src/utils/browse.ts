/**
 * Search, filters, sorting and pagination shared by every list of the app.
 * A list declares its criteria in a {@link BrowseConfig}; `useBrowse` holds
 * the state, and `SortControls` and `BrowseBar` render whatever the config declares.
 */
import { readDay } from './days';

export type SortDirection = 'asc' | 'desc';

export interface BrowseOption {
  value: string;
  label: string;
  /** Shown next to the label, such as how many items have it. */
  detail?: string;
  /** Other words a search among the options finds it by. */
  keywords?: readonly string[];
  /** The language of the label, when it is not that of the app. */
  lang?: string;
}

export interface FilterDef<T, C> {
  key: string;
  label: string;
  allLabel: string;
  /** Every option; options no item matches are dropped by {@link availableFilters}. */
  options: (items: T[], ctx: C) => BrowseOption[];
  matches: (item: T, value: string, ctx: C) => boolean;
  /**
   * The list's main division (e.g. its section): the other filters and the
   * sort orders are offered for what it leaves, and follow it when it changes.
   */
  scope?: boolean;
  /**
   * What is shown while nothing is chosen, when that is not everything: entries that somebody
   * put aside, for example, are only there when they are asked for.
   */
  unset?: (item: T, ctx: C) => boolean;
  /** For a filter that takes a day instead of an option: the day of an item, or "". */
  day?: (item: T) => string;
  /**
   * The values of an item. A long list with many options gives them, so that counting goes once
   * through the items and not once for each option.
   */
  values?: (item: T, ctx: C) => readonly string[];
  /** Names a search above the options, for when there are many. */
  searchLabel?: string;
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
  /** The most useful first: in a narrow window the last ones are under "More filters". */
  filters: FilterDef<T, C>[];
  sorts: SortDef<T, C>[];
}

export interface BrowseState {
  filters: Record<string, string>;
  sortBy: string;
  sortDir: SortDirection;
}

export interface AvailableFilter {
  def: { key: string; label: string; allLabel: string; searchLabel?: string };
  /** None for a filter that takes a day. */
  options: BrowseOption[] | null;
}

/** The options of a list from its labels, in their order. */
export const optionsOf = <T extends string>(
  labels: Readonly<Record<T, string>>,
): { value: T; label: string }[] =>
  (Object.entries(labels) as [T, string][]).map(([value, label]) => ({ value, label }));

/** Distinct options over `items`, in alphabetical order. */
export function distinctOptions<T>(
  items: T[],
  pick: (item: T) => BrowseOption[],
): BrowseOption[] {
  const byValue = new Map<string, BrowseOption>();
  for (const item of items) {
    for (const option of pick(item)) {
      if (option.value && !byValue.has(option.value)) {
        byValue.set(option.value, option);
      }
    }
  }
  return [...byValue.values()]
    .map(({ value, label, lang }) => (lang ? { value, label, lang } : { value, label }))
    .sort((a, b) => compareText(a.label, b.label));
}

/** A filter between exactly two named states. */
export function yesNoFilter<T, C>(
  key: string,
  label: string,
  allLabel: string,
  read: (item: T, ctx: C) => boolean,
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
    matches: (item, value, ctx) => read(item, ctx) === (value === 'yes'),
  };
}

/** The order that goes with a filter of fixed choices: that of its list. */
export function choiceSort<T, C>(filter: FilterDef<T, C>): SortDef<T, C> {
  return {
    key: filter.key,
    label: filter.label,
    defaultDir: 'asc',
    value: (item, ctx) => {
      const own = filter
        .options([item], ctx)
        .findIndex(({ value }) => filter.matches(item, value, ctx));
      return own < 0 ? null : own;
    },
  };
}

/** The filters "from" and "until" a day. One that is not complete yet filters nothing. */
export function dayFilters<T, C>(
  labels: { from: string; until: string },
  day: (item: T) => string,
): FilterDef<T, C>[] {
  const side = (
    key: keyof typeof labels,
    fits: (own: string, limit: string) => boolean,
  ): FilterDef<T, C> => ({
    key,
    label: labels[key],
    allLabel: '',
    day,
    options: () => [],
    matches: (item, value) => {
      const limit = readDay(value);
      const own = day(item);
      return limit === null || (own !== '' && fits(own, limit));
    },
  });
  return [
    side('from', (own, limit) => own >= limit),
    side('until', (own, limit) => own <= limit),
  ];
}

export function defaultState<T, C>(config: BrowseConfig<T, C>): BrowseState {
  const [firstSort] = config.sorts;
  return { filters: {}, sortBy: firstSort.key, sortDir: firstSort.defaultDir };
}

export function hasActiveFilters(state: BrowseState): boolean {
  return Object.values(state.filters).some(Boolean);
}

/** Whether an item is shown by one filter, as it is set now. */
function passes<T, C>(def: FilterDef<T, C>, item: T, state: BrowseState, ctx: C): boolean {
  const value = state.filters[def.key];
  return value ? def.matches(item, value, ctx) : (def.unset?.(item, ctx) ?? true);
}

/** The items left by the scope filters, which every other criterion is about. */
function scopedItems<T, C>(
  config: BrowseConfig<T, C>,
  items: T[],
  state: BrowseState,
  ctx: C,
): T[] {
  const scopes = config.filters.filter(
    (def) => def.scope && (state.filters[def.key] || def.unset),
  );
  return scopes.length === 0
    ? items
    : items.filter((item) => scopes.every((def) => passes(def, item, state, ctx)));
}

/** How many of the items each option matches. */
function countOptions<T, C>(
  def: FilterDef<T, C>,
  options: BrowseOption[],
  items: T[],
  ctx: C,
): number[] {
  if (!def.values) {
    return options.map(({ value }) => items.filter((item) => def.matches(item, value, ctx)).length);
  }
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const value of new Set(def.values(item, ctx))) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  return options.map(({ value }) => counts.get(value) ?? 0);
}

/**
 * Filters worth showing for these items: options that match at least one
 * item, and only filters that can actually narrow the list or are in use.
 */
export function availableFilters<T, C>(
  config: BrowseConfig<T, C>,
  items: T[],
  state: BrowseState,
  ctx: C,
): AvailableFilter[] {
  const scoped = scopedItems(config, items, state, ctx);
  return config.filters.flatMap((def): AvailableFilter[] => {
    const pool = def.scope ? items : scoped;
    if (def.day) {
      const days = new Set(pool.map(def.day).filter(Boolean));
      return days.size >= 2 || state.filters[def.key] ? [{ def, options: null }] : [];
    }
    const all = def.options(pool, ctx);
    const counts = countOptions(def, all, pool, ctx);
    const options = all.filter((_option, index) => counts[index] > 0);
    const narrows =
      options.length >= 2 && counts.some((count) => count > 0 && count < pool.length);
    return narrows || state.filters[def.key] ? [{ def, options }] : [];
  });
}

/** Sort orders worth showing: the list's own first one, the one in use, and those the items differ in. */
export function availableSorts<T, C>(
  config: BrowseConfig<T, C>,
  items: T[],
  state: BrowseState,
  ctx: C,
): SortDef<T, C>[] {
  const scoped = scopedItems(config, items, state, ctx);
  return scoped.length < 2
    ? []
    : config.sorts.filter(
        (sort, index) =>
          index === 0 ||
          sort.key === state.sortBy ||
          new Set(scoped.map((item) => sort.value(item, ctx))).size >= 2,
      );
}

/** `state` after its scope changed, without the filters and the sort that no longer apply. */
export function fitToScope<T, C>(
  config: BrowseConfig<T, C>,
  items: T[],
  state: BrowseState,
  ctx: C,
): BrowseState {
  const scoped = scopedItems(config, items, state, ctx);
  const filters = Object.fromEntries(
    config.filters.flatMap((def) => {
      const value = state.filters[def.key];
      // The part itself stays chosen, also when it is empty: that is what somebody asked for.
      const applies = value && (def.scope || scoped.some((item) => def.matches(item, value, ctx)));
      return applies ? [[def.key, value]] : [];
    }),
  );
  const sortStays = availableSorts(config, items, { ...state, sortBy: '' }, ctx).some(
    (sort) => sort.key === state.sortBy,
  );
  return { ...(sortStays ? state : defaultState(config)), filters };
}

/** Whether a scope filter differs between two states. */
export function scopeChanged<T, C>(
  config: BrowseConfig<T, C>,
  before: BrowseState,
  after: BrowseState,
): boolean {
  return config.filters.some(
    (def) => def.scope && (before.filters[def.key] ?? '') !== (after.filters[def.key] ?? ''),
  );
}

/** The order of two names, whatever their case and accents. */
export function compareText(a: string, b: string): number {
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
    config.filters.every((def) => passes(def, item, state, ctx)),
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
