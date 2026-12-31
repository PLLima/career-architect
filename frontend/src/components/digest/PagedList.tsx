import { type ReactNode, useRef, useState } from 'react';
import { PAGE_SIZE_OPTIONS, paginate } from '../../utils/pagination';
import { ListPages } from './ListPages';

interface PagedListProps<T> {
  items: readonly T[];
  /** Spoken name of the pages. */
  label: string;
  itemNoun: string;
  children: (items: T[]) => ReactNode;
}

/** The entries of a chapter, one page of them at a time. */
export function PagedList<T>({ items, label, itemNoun, children }: PagedListProps<T>) {
  const topRef = useRef<HTMLDivElement | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE_OPTIONS[0]);
  const { items: shown, ...slice } = paginate(items, page, pageSize);
  return (
    <div ref={topRef} className="scroll-mt-4">
      {children(shown)}
      {items.length > PAGE_SIZE_OPTIONS[0] && (
        <div className="px-3.5 pb-3">
          <ListPages
            {...slice}
            label={label}
            itemNoun={itemNoun}
            topRef={topRef}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      )}
    </div>
  );
}
