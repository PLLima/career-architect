import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../api/client';

/** The regions of a country: `null` when they could not be loaded, nothing while they are. */
export type Regions = Readonly<Record<string, readonly string[] | null | undefined>>;

/** The regions of each country, which are asked for once. */
export function useRegions(api: StudioApiClient, countries: readonly string[]) {
  const [regions, setRegions] = useState<Regions>({});
  const asked = useRef(new Set<string>());

  const load = useCallback(
    async (country: string) => {
      const show = (found: string[] | null | undefined) =>
        setRegions((now) => ({ ...now, [country]: found }));
      asked.current.add(country);
      show(undefined);
      show(await api.fetchRegions(country).catch(() => null));
    },
    [api],
  );
  useEffect(() => {
    countries.filter((country) => !asked.current.has(country)).forEach((country) => {
      void load(country);
    });
  }, [countries, load]);

  return { regions, load };
}
