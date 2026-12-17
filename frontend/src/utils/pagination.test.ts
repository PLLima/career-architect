import { describe, expect, it } from 'vitest';
import { PAGE_GAP, PAGE_SIZE_OPTIONS, buildPageWindow, paginate } from './pagination';

describe('paginate', () => {
  const items = Array.from({ length: 30 }, (_, index) => index + 1);

  it('slices pages with 1-based display indices', () => {
    expect(paginate(items, 1, 12)).toMatchObject({
      items: items.slice(0, 12),
      page: 1,
      pageCount: 3,
      firstIndex: 1,
      lastIndex: 12,
      total: 30,
    });
    expect(paginate(items, 3, 12)).toMatchObject({
      items: [25, 26, 27, 28, 29, 30],
      firstIndex: 25,
      lastIndex: 30,
    });
  });

  it('clamps out-of-range pages and sizes, and handles empty lists', () => {
    expect(paginate(items, 9, 12).page).toBe(3);
    expect(paginate(items, 0, 12).page).toBe(1);
    expect(paginate(items, Number.NaN, 12).page).toBe(1);
    expect(paginate(items, 1, 0).items).toEqual([1]);
    expect(paginate([], 4, 24)).toEqual({
      items: [],
      page: 1,
      pageCount: 1,
      firstIndex: 0,
      lastIndex: 0,
      total: 0,
    });
  });

  it('offers grid-friendly page sizes', () => {
    for (const size of PAGE_SIZE_OPTIONS) {
      expect(size % 12).toBe(0);
    }
  });
});

describe('buildPageWindow', () => {
  it('lists every page when there are few', () => {
    expect(buildPageWindow(1, 1)).toEqual([1]);
    expect(buildPageWindow(2, 4)).toEqual([1, 2, 3, 4]);
  });

  it('keeps first/last pages and collapses distant ranges into gaps', () => {
    expect(buildPageWindow(1, 10)).toEqual([1, 2, PAGE_GAP, 10]);
    expect(buildPageWindow(6, 10)).toEqual([1, PAGE_GAP, 5, 6, 7, PAGE_GAP, 10]);
    expect(buildPageWindow(10, 10)).toEqual([1, PAGE_GAP, 9, 10]);
  });

  it('shows a lone skipped page instead of a gap', () => {
    expect(buildPageWindow(4, 10)).toEqual([1, 2, 3, 4, 5, PAGE_GAP, 10]);
    expect(buildPageWindow(5, 7, 1)).toEqual([1, PAGE_GAP, 4, 5, 6, 7]);
  });
});
