import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_GAP, PAGE_SIZE_OPTIONS, buildPageWindow } from '../utils/pagination';
import { SelectMenu } from './ui/SelectMenu';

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

// Each state names its own colors: two background or text colors on one button
// leave the winner to the stylesheet's order (white on white in the light theme).
const PAGE_BUTTON_SHAPE =
  'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md border px-2 text-xs font-medium transition';
const NAV_BUTTON_CLASS = `${PAGE_BUTTON_SHAPE} cursor-pointer border-border-subtle bg-surface-panel text-text-secondary hover:border-accent hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border-subtle disabled:hover:text-text-secondary`;
const CURRENT_PAGE_CLASS = `${PAGE_BUTTON_SHAPE} cursor-default border-accent bg-accent text-white`;

interface PageButtonsProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}

/** Previous, the page numbers around the open one, and next. */
export function PageButtons({ page, pageCount, onPageChange }: PageButtonsProps) {
  return (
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
          <span key={`gap-${index}`} aria-hidden="true" className="px-1 text-xs text-text-muted">
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            aria-label={`Page ${item}`}
            aria-current={item === page ? 'page' : undefined}
            onClick={() => onPageChange(item)}
            className={item === page ? CURRENT_PAGE_CLASS : NAV_BUTTON_CLASS}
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
  );
}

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
        {firstIndex.toLocaleString('en-US')}–{lastIndex.toLocaleString('en-US')} of{' '}
        {total.toLocaleString('en-US')} {itemNoun}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <label
            htmlFor={selectId}
            className="cursor-text select-text text-xs font-medium text-text-muted"
          >
            Per page
          </label>
          <SelectMenu
            id={selectId}
            variant="toolbar"
            className="h-7 w-16"
            value={String(pageSize)}
            onChange={(next) => onPageSizeChange(Number(next))}
            options={PAGE_SIZE_OPTIONS.map((size) => ({
              value: String(size),
              label: String(size),
            }))}
          />
        </div>

        <PageButtons page={page} pageCount={pageCount} onPageChange={onPageChange} />
      </div>
    </nav>
  );
}
