import { useMemo, useState } from 'react';
import {
  availableFilters,
  availableSorts,
  browseItems,
  defaultState,
  fitToScope,
  matchesSearch,
  scopeChanged,
  type BrowseConfig,
  type BrowseState,
} from '../utils/browse';
import { DEFAULT_PAGE_SIZE, paginate } from '../utils/pagination';

interface BrowseOptions<T, C> {
  items: T[];
  config: BrowseConfig<T, C>;
  ctx: C;
  /** The text a search looks in. */
  searchText: (item: T) => string;
  initialPageSize?: number;
  /** Filters that are chosen from the start. */
  initialFilters?: Record<string, string>;
}

/** Search, filter, sort and page state of one list. Any change returns to page 1. */
export function useBrowse<T, C>({
  items,
  config,
  ctx,
  searchText,
  initialPageSize = DEFAULT_PAGE_SIZE,
  initialFilters = {},
}: BrowseOptions<T, C>) {
  const [state, setState] = useState<BrowseState>(() => ({
    ...defaultState(config),
    filters: initialFilters,
  }));
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const filters = useMemo(
    () => availableFilters(config, items, state, ctx),
    [config, items, state, ctx],
  );
  const sorts = useMemo(
    () => availableSorts(config, items, state, ctx),
    [config, items, state, ctx],
  );
  const visible = useMemo(
    () =>
      browseItems(
        config,
        query.trim() ? items.filter((item) => matchesSearch(searchText(item), query)) : items,
        state,
        ctx,
      ),
    [config, items, query, searchText, state, ctx],
  );
  const slice = useMemo(() => paginate(visible, page, pageSize), [visible, page, pageSize]);

  const change = (next: BrowseState) => {
    setState(scopeChanged(config, state, next) ? fitToScope(config, items, next, ctx) : next);
    setPage(1);
  };

  return {
    /** The items of the current page. */
    pageItems: slice.items,
    visible,
    /** Goes to the page of one item of `all`, without the search and filters that could hide it. */
    reveal: (item: T, all: T[]) => {
      const next = { ...state, filters: {} };
      setState(next);
      setQuery('');
      setPage(Math.floor(browseItems(config, all, next, ctx).indexOf(item) / pageSize) + 1);
    },
    sortProps: { sorts, state, onChange: change },
    barProps: {
      filters,
      state,
      query,
      visibleCount: visible.length,
      totalCount: items.length,
      onChange: change,
      onQueryChange: (next: string) => {
        setQuery(next);
        setPage(1);
      },
    },
    paginationProps: {
      page: slice.page,
      pageCount: slice.pageCount,
      pageSize,
      firstIndex: slice.firstIndex,
      lastIndex: slice.lastIndex,
      total: slice.total,
      onPageChange: setPage,
      onPageSizeChange: (next: number) => {
        setPageSize(next);
        setPage(1);
      },
    },
  };
}
