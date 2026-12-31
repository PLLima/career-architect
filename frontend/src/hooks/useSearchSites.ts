import { useCallback, useMemo } from 'react';
import type { StudioApiClient } from '../api/client';
import type { SearchSite } from '../api/digestTypes';
import { SITE_BROWSE, siteText } from '../components/digest/searchBrowse';
import { sectorNamesOf } from '../components/digest/sectorNames';
import { useBrowse } from './useBrowse';
import { useServed } from './useServed';

const NO_SITES: SearchSite[] = [];

/**
 * The sites that a person opens. They are asked for whenever their part is opened, because their
 * searches follow what the person looks for.
 */
export function useSearchSites(api: StudioApiClient, isOpen: boolean) {
  const fetchSites = useCallback((signal: AbortSignal) => api.fetchDigestSearches(signal), [api]);
  const { value, error, load } = useServed(
    isOpen ? fetchSites : null,
    'The sites could not be loaded.',
  );
  const names = useMemo(() => sectorNamesOf(value?.sectors ?? []), [value]);
  const sites = value?.sites ?? NO_SITES;
  const browse = useBrowse({ items: sites, config: SITE_BROWSE, ctx: names, searchText: siteText });
  return { sites, names, isLoaded: value !== null, error, load, browse };
}

export type SearchSites = ReturnType<typeof useSearchSites>;
