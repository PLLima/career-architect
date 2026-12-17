import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_GAP, PAGE_SIZE_OPTIONS, buildPageWindow } from '../utils/pagination';

interface PaginationControlsProps {
  /** Accessible name of the navigation landmark, e.g. "Resumes pages". */
  label: string;
  page: number;
  pageCount: number;
  pageSize: number;
  firstIndex: number;
  lastIndex: number;
  total: number;
  itemNoun?: string;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

const NAV_BUTTON_CLASS =
  'inline-flex h-7 min-w-7 cursor-pointer items-center justify-center gap-1 rounded-md border border-border-subtle bg-surface-panel px-2 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border-subtle disabled:hover:text-text-secondary';

/**
 * Page navigation with a "per page" selector, shared by paginated lists so
 * only one page of rows (and their preview images) is rendered at a time.
 */
export function PaginationControls({
  label,
  page,
  pageCount,
  pageSize,
  firstIndex,
  lastIndex,
  total,
  itemNoun = 'items',
  onPageChange,
  onPageSizeChange,
}: PaginationControlsProps) {
  const selectId = `${label.replace(/\W+/g, '-').toLowerCase()}-page-size`;
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3"
    >
      <p className="cursor-text select-text text-xs text-text-muted" aria-live="polite">
        {firstIndex}–{lastIndex} of {total} {itemNoun}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <label htmlFor={selectId} className="text-xs font-medium text-text-muted">
            Per page
          </label>
          <select
            id={selectId}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-7 cursor-pointer rounded-md border border-border-subtle bg-surface-panel px-1.5 text-xs text-text-primary outline-none focus:border-accent"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className={NAV_BUTTON_CLASS}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          {buildPageWindow(page, pageCount).map((item, index) =>
            item === PAGE_GAP ? (
              <span
                key={`gap-${index}`}
                aria-hidden="true"
                className="px-1 text-xs text-text-muted"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-label={`Page ${item}`}
                aria-current={item === page ? 'page' : undefined}
                onClick={() => onPageChange(item)}
                className={
                  item === page
                    ? `${NAV_BUTTON_CLASS} border-accent bg-accent text-white hover:text-white`
                    : NAV_BUTTON_CLASS
                }
              >
                {item}
              </button>
            ),
          )}
          <button
            type="button"
            aria-label="Next page"
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
            className={NAV_BUTTON_CLASS}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </nav>
  );
}
