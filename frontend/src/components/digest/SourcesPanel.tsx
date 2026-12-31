import { CircleCheckBig, CircleOff, Plus, Undo2 } from 'lucide-react';
import { type RefObject, useId, useMemo, useRef, useState } from 'react';
import { type DigestSource, type DigestSources, OWN_SECTOR } from '../../api/digestTypes';
import { useBrowse } from '../../hooks/useBrowse';
import { useOpenChapters } from '../../hooks/useOpenChapters';
import type { SourceSwitches } from '../../hooks/useSourceSwitches';
import { hasActiveFilters } from '../../utils/browse';
import { countOf } from '../../utils/countOf';
import { BrowseBar } from '../ui/BrowseBar';
import { CountTiles } from '../ui/CountTiles';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { SortControls } from '../ui/SortControls';
import type { Tone } from '../ui/tones';
import { ActionButton } from './ActionButton';
import { Chapter } from './Chapter';
import { EMPTY_CLASS } from './emptyState';
import { ListPages } from './ListPages';
import { PagedList } from './PagedList';
import { barWithoutPart, withPart } from './partBar';
import { chaptersOf, sectorNamesOf } from './sectorNames';
import { SECTOR_SORT, SOURCE_BROWSE, SOURCE_PART_FILTER, sourceText } from './sourceBrowse';
import { SOURCE_PARTS, type SourcePart, isInSourcePart } from './sourceMeta';
import { SourceRow } from './SourceRow';

const LIST_CLASS = 'divide-y divide-border-subtle';
const BOX_CLASS = 'rounded-xl border border-border-subtle bg-surface-panel';

const PART_TONES: Partial<Record<SourcePart, Tone>> = {
  wanted: 'accent',
  problem: 'yours',
  off: 'neutral',
};

/** Where a problem with the two buttons for every list is said. */
const EVERY_LIST = 'every list';
/** A sector can have the key of a list. */
const sectorSwitch = (key: string): string => `sector ${key}`;

/** Many lists that were switched together, for as long as that can be undone in one step. */
interface BulkChange {
  at: string;
  keys: string[];
  isOn: boolean;
}

interface BulkSwitchProps {
  /** How many lists are shown, and how many of them are in use. */
  total: number;
  used: number;
  last: BulkChange | null;
  problem: string | undefined;
  onSwitch: (isOn: boolean) => void;
  onUndo: () => void;
}

/** Uses every list that is shown, or none of them. */
function BulkSwitch({ total, used, last, problem, onSwitch, onUndo }: BulkSwitchProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="min-w-0 cursor-text select-text text-xs text-text-secondary">
          <span className="font-semibold text-text-primary">
            {used.toLocaleString('en-US')} of {countOf(total, 'list')}
          </span>{' '}
          shown here {used === 1 ? 'is' : 'are'} in use
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            icon={CircleCheckBig}
            isOff={used === total}
            className={`${secondaryButtonClass} [&>svg]:text-success`}
            onClick={() => onSwitch(true)}
          >
            Use All
          </ActionButton>
          <ActionButton
            icon={CircleOff}
            isOff={used === 0}
            className={`${secondaryButtonClass} [&>svg]:text-danger`}
            onClick={() => onSwitch(false)}
          >
            Use None
          </ActionButton>
        </div>
      </div>
      <div role="status" className="empty:hidden">
        {last && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border-subtle px-3.5 py-2 text-xs text-text-secondary">
            <p className="min-w-0 cursor-text select-text">
              {countOf(last.keys.length, 'list')} {last.keys.length === 1 ? 'is' : 'are'}{' '}
              {last.isOn ? 'in use now.' : 'no longer in use.'}
            </p>
            <ActionButton icon={Undo2} onClick={onUndo}>
              Undo
            </ActionButton>
          </div>
        )}
      </div>
      {problem && (
        <p role="alert" className="cursor-text select-text text-xs wrap-anywhere text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}

interface SourcesPanelProps {
  lists: DigestSources;
  switches: SourceSwitches;
  /** The part of the lists that is shown first. */
  startsWith: SourcePart;
  /** Keys of the lists that are being read once more. */
  checking: ReadonlySet<string>;
  /** Why a list could not be read once more. */
  checkProblem: { key: string; message: string } | null;
  addRef: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
  onCheck: (source: DigestSource) => void;
  onRemove: (source: DigestSource) => void;
}

/**
 * The lists of jobs that a look can read, some thousands: by sector, each a chapter with one
 * switch, or found by a search and filters.
 */
export function SourcesPanel({
  lists: { sectors, sources },
  switches,
  startsWith,
  checking,
  checkProblem,
  addRef,
  onAdd,
  onCheck,
  onRemove,
}: SourcesPanelProps) {
  const titleId = useId();
  const topRef = useRef<HTMLDivElement | null>(null);
  const chaptersOpen = useOpenChapters();
  const [bulk, setBulk] = useState<BulkChange | null>(null);
  const names = useMemo(() => sectorNamesOf(sectors), [sectors]);
  const { sortProps, barProps, paginationProps, visible, pageItems } = useBrowse({
    items: sources,
    config: SOURCE_BROWSE,
    ctx: names,
    searchText: sourceText,
    initialFilters: startsWith ? { [SOURCE_PART_FILTER]: startsWith } : undefined,
  });
  const { state, query } = barProps;
  const part = (state.filters[SOURCE_PART_FILTER] ?? '') as SourcePart;
  const bar = barWithoutPart(barProps, SOURCE_PART_FILTER);
  // Whoever searches, filters or sorts wants to see lists, and not where they could be.
  const hasChapters =
    state.sortBy === SECTOR_SORT &&
    !query.trim() &&
    (part === '' || part === 'wanted') &&
    !hasActiveFilters(bar.state);

  const tiles = useMemo(
    () =>
      (Object.keys(SOURCE_PARTS) as SourcePart[]).map((value) => ({
        value,
        label: SOURCE_PARTS[value],
        count: sources.filter((source) => isInSourcePart(source, value)).length,
        tone: PART_TONES[value],
      })),
    [sources],
  );
  const chapters = useMemo(
    () => (hasChapters ? chaptersOf(visible, ({ sector }) => sector, names) : []),
    [hasChapters, visible, names],
  );

  /** Switches those that are not that way yet, so that it can be undone exactly. */
  const switchAll = (at: string, all: readonly DigestSource[], isOn: boolean) => {
    const keys = all.filter((source) => switches.isOn(source) !== isOn).map(({ key }) => key);
    if (keys.length > 0) {
      switches.change(at, keys, isOn);
      setBulk({ at, keys, isOn });
    }
  };
  const row = (source: DigestSource) => (
    <SourceRow
      key={source.key}
      source={source}
      isOn={switches.isOn(source)}
      sector={hasChapters ? undefined : names.get(source.sector)?.name}
      showsFit={part !== 'wanted'}
      problem={
        switches.problemAt(source.key) ??
        (checkProblem?.key === source.key ? checkProblem.message : undefined)
      }
      isChecking={checking.has(source.key)}
      onSwitch={(isOn) => {
        setBulk(null);
        switches.change(source.key, [source.key], isOn);
      }}
      onCheck={() => onCheck(source)}
      onRemove={source.sector === OWN_SECTOR ? () => onRemove(source) : undefined}
    />
  );

  return (
    <section aria-labelledby={titleId} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id={titleId}
          className="cursor-text select-text text-sm font-semibold text-text-primary"
        >
          Lists of employers and job sites
        </h3>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <button ref={addRef} type="button" onClick={onAdd} className={secondaryButtonClass}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Add a List
          </button>
          <SortControls {...sortProps} />
        </div>
      </div>
      <CountTiles
        label="Show lists by how they stand"
        columnsClass="@md:grid-cols-3 @3xl:grid-cols-5"
        tiles={tiles}
        value={part}
        onChange={(value) => barProps.onChange(withPart(state, SOURCE_PART_FILTER, value))}
      />
      <BrowseBar itemNoun="lists" {...bar} />

      {visible.length === 0 ? (
        <p className={EMPTY_CLASS}>
          {sources.some((source) => isInSourcePart(source, part))
            ? 'No lists match your search and filters.'
            : part === 'own'
              ? 'You have not added a list yet.'
              : 'There is no list like that at the moment.'}
        </p>
      ) : (
        <>
          <BulkSwitch
            total={visible.length}
            used={visible.filter(switches.isOn).length}
            last={bulk && !switches.problemAt(bulk.at) ? bulk : null}
            problem={switches.problemAt(EVERY_LIST)}
            onSwitch={(isOn) => switchAll(EVERY_LIST, visible, isOn)}
            onUndo={() => {
              switches.change(EVERY_LIST, bulk!.keys, !bulk!.isOn);
              setBulk(null);
            }}
          />
          <div ref={topRef} className="scroll-mt-4 space-y-4">
            {hasChapters ? (
              <ul aria-label="Sectors" className={`${LIST_CLASS} ${BOX_CLASS}`}>
                {chapters.map(({ key, name, items: all }) => {
                  const inUse = all.filter(switches.isOn).length;
                  const wanted = all.filter((source) => source.is_wanted).length;
                  return (
                    <Chapter
                      key={key}
                      headingLevel="h4"
                      name={name}
                      detail={[
                        countOf(all.length, 'list'),
                        inUse === all.length
                          ? 'all in use'
                          : `${inUse === 0 ? 'none' : inUse.toLocaleString('en-US')} in use`,
                        ...(part === '' && wanted > 0
                          ? [`${wanted.toLocaleString('en-US')} ${wanted === 1 ? 'fits' : 'fit'}`]
                          : []),
                      ].join(' · ')}
                      isOpen={chaptersOpen.isOpen(key)}
                      onToggle={() => chaptersOpen.toggle(key)}
                      control={
                        <input
                          type="checkbox"
                          aria-label={`Use the lists of ${name}`}
                          checked={inUse === all.length}
                          ref={(box) => {
                            if (box) {
                              box.indeterminate = inUse > 0 && inUse < all.length;
                            }
                          }}
                          onChange={(event) =>
                            switchAll(sectorSwitch(key), all, event.target.checked)
                          }
                          className="shrink-0 accent-accent"
                        />
                      }
                      problem={switches.problemAt(sectorSwitch(key))}
                    >
                      <PagedList items={all} label={`Pages of ${name}`} itemNoun="lists">
                        {(shown) => <ul className={LIST_CLASS}>{shown.map(row)}</ul>}
                      </PagedList>
                    </Chapter>
                  );
                })}
              </ul>
            ) : (
              <>
                <ul className={`${LIST_CLASS} ${BOX_CLASS}`}>{pageItems.map(row)}</ul>
                <ListPages
                  label="Lists pages"
                  itemNoun="lists"
                  topRef={topRef}
                  {...paginationProps}
                />
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
