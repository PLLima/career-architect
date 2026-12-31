import { ClipboardPaste } from 'lucide-react';
import { useMemo, useRef } from 'react';
import type { SearchSite } from '../../api/digestTypes';
import type { SearchSites } from '../../hooks/useSearchSites';
import { useOpenChapters } from '../../hooks/useOpenChapters';
import { hasActiveFilters } from '../../utils/browse';
import { countOf } from '../../utils/countOf';
import { commandKey } from '../../utils/platform';
import { BrowseBar } from '../ui/BrowseBar';
import { CountTiles } from '../ui/CountTiles';
import { primaryButtonClass } from '../ui/dialogButtons';
import { Chapter } from './Chapter';
import { EMPTY_CLASS } from './emptyState';
import { ListPages } from './ListPages';
import { LoadState } from './LoadState';
import { PagedList } from './PagedList';
import { barWithoutPart, withPart } from './partBar';
import { SITE_PARTS, SITE_PART_FILTER, SITE_SECTOR_SORT, type SitePart } from './searchBrowse';
import { SearchSiteCard } from './SearchSiteCard';
import { type SectorNames, chaptersOf } from './sectorNames';

/** With so few sites, nobody has to open a chapter first. */
const FEW_SITES = 24;

/** How the jobs of these sites get into the app, which is what this part is for. */
function PasteGuide({ onPaste }: { onPaste: () => void }) {
  const steps = [
    ['Open a search', 'It opens in your browser, where you are signed in, if the site asks for that.'],
    [
      'Copy the page',
      `Scroll to the end of the list. ${commandKey()}+A selects the page, and ${commandKey()}+C copies it.`,
    ],
    ['Paste it here', 'The app finds the jobs in it and keeps those that fit.'],
  ];
  return (
    <section
      aria-label="How these jobs get into the app"
      className="@container rounded-xl border border-accent/40 bg-accent/5 p-4"
    >
      <div className="flex flex-col gap-4 @3xl:flex-row @3xl:items-center">
        <div className="min-w-0 flex-1 space-y-3">
          <p className="max-w-3xl cursor-text select-text text-xs leading-relaxed text-text-secondary">
            The app does not read these sites by itself: they do not allow programs to do that, ask
            for an account, show their jobs only in a browser, or are built in a way that it cannot
            read yet. You can still have their jobs here:
          </p>
          <ol className="grid gap-3 @lg:grid-cols-3">
            {steps.map(([title, about], index) => (
              <li key={title} className="flex gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex h-5 w-5 shrink-0 select-none items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-white"
                >
                  {index + 1}
                </span>
                <span className="min-w-0 cursor-text select-text text-xs leading-relaxed">
                  <span className="block font-semibold text-text-primary">{title}</span>
                  <span className="block text-text-secondary">{about}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <button
          type="button"
          onClick={onPaste}
          className={`${primaryButtonClass} shrink-0 justify-center px-4! py-2.5! text-sm!`}
        >
          <ClipboardPaste aria-hidden="true" className="h-4 w-4" />
          Paste a Copied Page
        </button>
      </div>
    </section>
  );
}

const cards = (sites: readonly SearchSite[], headingLevel: 'h3' | 'h4') => (
  <ul className="grid gap-2.5 @3xl:grid-cols-2">
    {sites.map((site) => (
      <li key={site.key}>
        <SearchSiteCard site={site} headingLevel={headingLevel} />
      </li>
    ))}
  </ul>
);

/** The sites by sector, each a chapter that can be opened. */
function SiteChapters({ sites, names }: { sites: readonly SearchSite[]; names: SectorNames }) {
  const chapters = useMemo(
    () => chaptersOf(sites, ({ sectors: [first = ''] }) => first, names, 'For every kind of work'),
    [sites, names],
  );
  const open = useOpenChapters(
    (sites.length <= FEW_SITES ? chapters : chapters.slice(0, 1)).map(({ key }) => key),
  );
  return (
    <ul
      aria-label="Sectors"
      className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-panel"
    >
      {chapters.map(({ key, name, items }) => (
        <Chapter
          key={key}
          headingLevel="h3"
          name={name}
          detail={countOf(items.length, 'site')}
          isOpen={open.isOpen(key)}
          onToggle={() => open.toggle(key)}
        >
          <PagedList items={items} label={`Pages of ${name}`} itemNoun="sites">
            {(shown) => <div className="@container p-3">{cards(shown, 'h4')}</div>}
          </PagedList>
        </Chapter>
      ))}
    </ul>
  );
}

interface SearchesPanelProps {
  found: SearchSites;
  onPaste: () => void;
  onChooseWish: () => void;
}

/** Sites that the app does not read, with searches for what a person looks for. */
export function SearchesPanel({ found, onPaste, onChooseWish }: SearchesPanelProps) {
  const topRef = useRef<HTMLDivElement | null>(null);
  const { sites, names, isLoaded, error, load, browse } = found;
  const { barProps, paginationProps, visible, pageItems } = browse;
  const { state, query } = barProps;
  const part = (state.filters[SITE_PART_FILTER] ?? '') as SitePart;
  const bar = barWithoutPart(barProps, SITE_PART_FILTER);
  const hasChapters =
    state.sortBy === SITE_SECTOR_SORT && !query.trim() && !hasActiveFilters(bar.state);
  const inPart = (value: SitePart) =>
    value === 'all' ? sites.length : sites.filter((site) => site.is_wanted).length;
  const hasUntried = visible.some((site) => !site.is_tried);

  return (
    <div className="space-y-4">
      <PasteGuide onPaste={onPaste} />
      {(error || !isLoaded) && (
        <LoadState error={error} loading="Loading the sites..." onRetry={() => void load()} />
      )}
      {isLoaded && sites.length === 0 && (
        <p className={EMPTY_CLASS}>There is no site to open yourself at the moment.</p>
      )}
      {sites.length > 0 && (
        <>
          <CountTiles
            label="Show sites by whether they fit"
            columnsClass="max-w-xl"
            tiles={(Object.keys(SITE_PARTS) as SitePart[]).map((value) => ({
              value,
              label: SITE_PARTS[value],
              count: inPart(value),
              tone: value === '' ? 'accent' : undefined,
            }))}
            value={part}
            onChange={(value) => barProps.onChange(withPart(state, SITE_PART_FILTER, value))}
          />
          {inPart(part) > 0 && (
            <BrowseBar itemNoun="sites" {...bar} totalCount={inPart(part)} />
          )}
          {hasUntried && (
            <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
              Address never tried: nobody could check where it leads, so it can show an error or
              something else than your search.
            </p>
          )}
          {visible.length === 0 ? (
            <p className={EMPTY_CLASS}>
              {inPart(part) > 0 ? (
                'No sites match your search and filters.'
              ) : (
                <>
                  No site has a search for what you look for. All Sites shows the others, and you
                  can also change{' '}
                  <button
                    type="button"
                    onClick={onChooseWish}
                    className="cursor-pointer font-medium text-accent underline underline-offset-2"
                  >
                    What You Look For
                  </button>
                  .
                </>
              )}
            </p>
          ) : hasChapters ? (
            <SiteChapters key={part} sites={visible} names={names} />
          ) : (
            <div ref={topRef} className="@container scroll-mt-4 space-y-4">
              {cards(pageItems, 'h3')}
              <ListPages
                label="Sites pages"
                itemNoun="sites"
                topRef={topRef}
                {...paginationProps}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
