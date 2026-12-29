import type { ComponentProps, RefObject } from 'react';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';

interface ListPagesProps extends ComponentProps<typeof PaginationControls> {
  /** The list, whose start another page shows. */
  topRef: RefObject<HTMLElement | null>;
}

/** The pages of a list; a short one that is whole on its page has none. */
export function ListPages({ topRef, ...pages }: ListPagesProps) {
  if (pages.total <= PAGE_SIZE_OPTIONS[0] && pages.pageCount <= 1) {
    return null;
  }
  return (
    <PaginationControls
      {...pages}
      onPageChange={(page) => {
        pages.onPageChange(page);
        topRef.current?.scrollIntoView?.({ block: 'start' });
      }}
    />
  );
}
