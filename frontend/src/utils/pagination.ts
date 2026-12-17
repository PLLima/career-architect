/**
 * Pure client-side pagination helpers. Page sizes are multiples of 12 so card
 * grids (1, 2, 3 or 4 columns) always end on a full row.
 */

export const PAGE_SIZE_OPTIONS = [12, 24, 48, 96] as const;
export const DEFAULT_PAGE_SIZE = 24;

/** Gap marker in {@link buildPageWindow} output. */
export const PAGE_GAP = 'gap' as const;
export type PageWindowItem = number | typeof PAGE_GAP;

export interface PageSlice<T> {
  items: T[];
  /** 1-based page, clamped into `[1, pageCount]`. */
  page: number;
  pageCount: number;
  /** 1-based index of the first item on the page (0 when empty). */
  firstIndex: number;
  /** 1-based index of the last item on the page (0 when empty). */
  lastIndex: number;
  total: number;
}

/** Slice `items` to one page, clamping out-of-range pages (e.g. after deletes). */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): PageSlice<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const start = (current - 1) * size;
  const pageItems = items.slice(start, start + size);
  return {
    items: pageItems,
    page: current,
    pageCount,
    firstIndex: pageItems.length > 0 ? start + 1 : 0,
    lastIndex: start + pageItems.length,
    total,
  };
}

/**
 * Compact page-number window: always the first and last page, `siblings`
 * pages around the current one, and {@link PAGE_GAP} where pages are skipped.
 * A gap never hides a single page (that page is shown instead).
 */
export function buildPageWindow(page: number, pageCount: number, siblings = 1): PageWindowItem[] {
  const pages = new Set<number>([1, pageCount]);
  for (let p = page - siblings; p <= page + siblings; p += 1) {
    if (p >= 1 && p <= pageCount) {
      pages.add(p);
    }
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const window: PageWindowItem[] = [];
  sorted.forEach((p, index) => {
    const prev = sorted[index - 1];
    if (prev !== undefined && p - prev === 2) {
      window.push(prev + 1);
    } else if (prev !== undefined && p - prev > 2) {
      window.push(PAGE_GAP);
    }
    window.push(p);
  });
  return window;
}
