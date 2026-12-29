import { ClipboardPaste } from 'lucide-react';
import { useRef } from 'react';
import type { PreparedSearch } from '../../api/digestTypes';
import type { useBrowse } from '../../hooks/useBrowse';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { EMPTY_CLASS } from './FoundJobsPanel';

/** "Data in France", "Data, everywhere". */
const titleOf = ({ field, country }: PreparedSearch): string =>
  country ? `${field} in ${country}` : `${field}, everywhere`;

interface SearchesPanelProps {
  searches: readonly PreparedSearch[];
  browse: ReturnType<typeof useBrowse<PreparedSearch, null>>;
  onPaste: () => void;
}

/** Searches at sites that let no program read their lists, for a person to open. */
export function SearchesPanel({ searches, browse, onPaste }: SearchesPanelProps) {
  const topRef = useRef<HTMLUListElement | null>(null);
  const { pageItems, visible, barProps, paginationProps } = browse;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 cursor-text select-text text-xs leading-relaxed text-text-muted">
          These sites do not allow programs to read their lists, or show them only in a browser, so
          the app never reads them by itself. Open a search in your browser, copy the page there,
          and paste it here: the app then finds the jobs in it.
        </p>
        <button type="button" onClick={onPaste} className={secondaryButtonClass}>
          <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
          Paste a Copied Page
        </button>
      </div>
      {searches.length === 0 ? (
        <p className={EMPTY_CLASS}>There is no prepared search for what you look for.</p>
      ) : (
        <>
          <BrowseBar itemNoun="prepared searches" {...barProps} />
          {visible.length === 0 ? (
            <p className={EMPTY_CLASS}>No prepared searches match your search and filters.</p>
          ) : (
            <ul ref={topRef} className="grid gap-2.5 sm:grid-cols-2">
              {pageItems.map((search) => (
                <li
                  key={`${search.site} ${search.url}`}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border-subtle bg-surface-panel px-3.5 py-3"
                >
                  <p className="min-w-0 flex-1 basis-40 cursor-text select-text text-xs wrap-anywhere">
                    <span className="block font-medium text-text-primary">{titleOf(search)}</span>
                    <span className="block text-[11px] text-text-muted">{search.site}</span>
                  </p>
                  <OpenLinkButton
                    href={search.url}
                    label="Open Search"
                    subject={`${titleOf(search)}, ${search.site}`}
                  />
                </li>
              ))}
            </ul>
          )}
          {visible.length > PAGE_SIZE_OPTIONS[0] && (
            <PaginationControls
              label="Searches pages"
              itemNoun="prepared searches"
              {...paginationProps}
              onPageChange={(page) => {
                paginationProps.onPageChange(page);
                topRef.current?.scrollIntoView?.({ block: 'start' });
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
