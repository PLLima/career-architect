import { type FilterDef, type SortDef, distinctOptions } from '../../utils/browse';

/** What an item is filtered by: names, of which it can have several, or none. */
type Read<T, C> = (item: T, ctx: C) => readonly string[];

/** A filter by the names an item has. `searchLabel` names the search in a long list of them. */
export const byNames = <T, C>(
  key: string,
  label: string,
  allLabel: string,
  read: Read<T, C>,
  searchLabel?: string,
): FilterDef<T, C> => ({
  key,
  label,
  allLabel,
  searchLabel,
  options: (items, ctx) =>
    distinctOptions(items, (item) => read(item, ctx).map((name) => ({ value: name, label: name }))),
  values: read,
  matches: (item, value, ctx) => read(item, ctx).includes(value),
});

/** The order by the first of these names; an item without one comes last. */
export const sortByNames = <T, C>(
  { key, label }: FilterDef<T, C>,
  read: Read<T, C>,
): SortDef<T, C> => ({
  key,
  label,
  value: (item, ctx) => read(item, ctx)[0] || null,
  defaultDir: 'asc',
});
