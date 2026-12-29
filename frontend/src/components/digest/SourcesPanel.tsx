import { Plus } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import type { Digest, DigestSource, SourceGroup } from '../../api/digestTypes';
import type { useBrowse } from '../../hooks/useBrowse';
import type { SourceSwitches } from '../../hooks/useSourceSwitches';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { secondaryButtonClass, smallButtonClass } from '../ui/dialogButtons';
import { GROUP_LABELS, SOURCE_GROUPS } from './digestMeta';
import { EMPTY_CLASS } from './FoundJobsPanel';
import { SourceRow } from './SourceRow';

const LIST_CLASS =
  'divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-panel';

/** A group of lists with how many of them are read, and all of them at once. */
function Group({
  group,
  all,
  switches,
  children,
}: {
  group: SourceGroup;
  /** Every list of the group, also those that a search or a filter hides. */
  all: readonly DigestSource[];
  switches: SourceSwitches;
  children: ReactNode;
}) {
  const titleId = useId();
  const used = all.filter(switches.isOn);
  const unused = all.filter((source) => !switches.isOn(source));
  const problem = switches.problemAt(group);
  const button = (label: string, sources: readonly DigestSource[], isOn: boolean) => (
    <button
      type="button"
      aria-describedby={titleId}
      aria-disabled={sources.length === 0}
      onClick={() => {
        if (sources.length > 0) {
          switches.switchGroup(
            group,
            sources.map(({ key }) => key),
            isOn,
          );
        }
      }}
      className={`${smallButtonClass} aria-disabled:cursor-not-allowed aria-disabled:opacity-45`}
    >
      {label}
    </button>
  );
  return (
    <section aria-labelledby={titleId} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h3
          id={titleId}
          className="min-w-0 cursor-text select-text text-xs font-semibold text-text-primary"
        >
          {GROUP_LABELS[group]}
          <span className="font-normal text-text-muted">
            {' '}
            · {used.length} of {all.length} in use
          </span>
        </h3>
        <div className="flex items-center gap-2">
          {button('Use All', unused, true)}
          {button('Use None', used, false)}
        </div>
      </div>
      {problem && (
        <p role="alert" className="cursor-text select-text text-xs wrap-anywhere text-danger">
          {problem}
        </p>
      )}
      {children}
    </section>
  );
}

interface SourcesPanelProps {
  sources: Digest['sources'];
  browse: ReturnType<typeof useBrowse<DigestSource, null>>;
  switches: SourceSwitches;
  onAdd: () => void;
  onRemove: (source: DigestSource) => void;
}

/** The lists of jobs that a look reads, and what the last one found in each. */
export function SourcesPanel({ sources, browse, switches, onAdd, onRemove }: SourcesPanelProps) {
  const topRef = useRef<HTMLDivElement | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const { pageItems, visible, barProps, paginationProps } = browse;

  // The button that removed a list went with it.
  const known = useRef(sources.length);
  useEffect(() => {
    if (sources.length < known.current && document.activeElement === document.body) {
      addRef.current?.focus();
    }
    known.current = sources.length;
  }, [sources.length]);

  const list = (items: readonly DigestSource[]) => (
    <ul className={LIST_CLASS}>
      {items.map((source) => (
        <SourceRow
          key={source.key}
          source={source}
          isOn={switches.isOn(source)}
          problem={switches.problemAt(source.key)}
          onSwitch={(isOn) => switches.switchOne(source.key, isOn)}
          onRemove={source.group === 'own' ? () => onRemove(source) : undefined}
        />
      ))}
    </ul>
  );
  // In any other order the groups are mixed.
  const groups =
    barProps.state.sortBy === 'group'
      ? (barProps.state.sortDir === 'asc' ? SOURCE_GROUPS : [...SOURCE_GROUPS].reverse()).filter(
          (group) => pageItems.some((source) => source.group === group),
        )
      : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 cursor-text select-text text-xs leading-relaxed text-text-muted">
          A look reads every list with a check mark, slowly and within the rules of each site. A
          change counts from the next look on.
        </p>
        <button ref={addRef} type="button" onClick={onAdd} className={secondaryButtonClass}>
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          Add a List
        </button>
      </div>
      <BrowseBar itemNoun="lists" {...barProps} />
      <div ref={topRef} className="space-y-5">
        {groups.length > 0
          ? groups.map((group) => (
              <Group
                key={group}
                group={group}
                all={sources.filter((source) => source.group === group)}
                switches={switches}
              >
                {list(pageItems.filter((source) => source.group === group))}
              </Group>
            ))
          : visible.length > 0 && list(pageItems)}
        {visible.length === 0 && (
          <p className={EMPTY_CLASS}>No lists match your search and filters.</p>
        )}
      </div>
      {visible.length > PAGE_SIZE_OPTIONS[0] && (
        <PaginationControls
          label="Lists pages"
          itemNoun="lists"
          {...paginationProps}
          onPageChange={(page) => {
            paginationProps.onPageChange(page);
            topRef.current?.scrollIntoView?.({ block: 'start' });
          }}
        />
      )}
    </div>
  );
}
