import type { Sector } from '../../api/digestTypes';

/** The name of each sector by its key, and its place in the order in which they are shown. */
export type SectorNames = ReadonlyMap<string, { name: string; at: number }>;

export const sectorNamesOf = (sectors: readonly Sector[]): SectorNames =>
  new Map(sectors.map(({ key, name }, at) => [key, { name, at }]));

export interface SectorChapter<T> {
  key: string;
  name: string;
  items: T[];
}

/** The items by sector, in the order in which their sectors appear first. */
export function chaptersOf<T>(
  items: readonly T[],
  sectorOf: (item: T) => string,
  names: SectorNames,
  /** The name for items of no sector. */
  without = '',
): SectorChapter<T>[] {
  const bySector = new Map<string, T[]>();
  for (const item of items) {
    const key = sectorOf(item);
    const others = bySector.get(key);
    if (others) {
      others.push(item);
    } else {
      bySector.set(key, [item]);
    }
  }
  return [...bySector].map(([key, own]) => ({
    key,
    name: key ? (names.get(key)?.name ?? key) : without,
    items: own,
  }));
}
