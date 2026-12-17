import { RotateCcw } from 'lucide-react';
import type { ProfileSectionName } from '../../api/profileTypes';
import { SelectMenu } from '../ui/SelectMenu';
import { SortDirectionButton } from '../ui/SortDirectionButton';
import {
  SECTION_BROWSE_CONFIG,
  type AvailableFilter,
  type SectionBrowseState,
} from './sectionBrowse';

interface SectionBrowseBarProps {
  section: ProfileSectionName;
  /** Lower-case plural for the "Showing X of Y ..." line, e.g. "experiences". */
  itemNoun: string;
  filters: AvailableFilter[];
  state: SectionBrowseState;
  visibleCount: number;
  totalCount: number;
  onChange: (next: SectionBrowseState) => void;
  onReset: () => void;
}

const LABEL_CLASS = 'block text-[11px] font-medium text-text-muted';

/** Filter dropdowns, sort order and result count above a Career Database section list. */
export function SectionBrowseBar({
  section,
  itemNoun,
  filters,
  state,
  visibleCount,
  totalCount,
  onChange,
  onReset,
}: SectionBrowseBarProps) {
  const { sorts } = SECTION_BROWSE_CONFIG[section];
  const filtersActive = filters.some(({ def }) => Boolean(state.filters[def.key]));
  const sortId = `section-sort-${section}`;

  return (
    <div
      data-testid="section-browse-bar"
      className="rounded-xl border border-border-subtle bg-surface-panel p-3"
    >
      <div className="flex flex-wrap items-end gap-2.5">
        {filters.map(({ def, options }) => {
          const id = `section-filter-${section}-${def.key}`;
          return (
            <div key={def.key} className="w-full space-y-1 sm:w-44">
              <label htmlFor={id} className={LABEL_CLASS}>
                {def.label}
              </label>
              <SelectMenu
                id={id}
                value={state.filters[def.key] ?? ''}
                onChange={(value) =>
                  onChange({ ...state, filters: { ...state.filters, [def.key]: value } })
                }
                options={[{ value: '', label: def.allLabel }, ...options]}
              />
            </div>
          );
        })}
        <div className="flex items-end gap-2 sm:ml-auto">
          <div className="space-y-1">
            <label htmlFor={sortId} className={LABEL_CLASS}>
              Sort by
            </label>
            <SelectMenu
              id={sortId}
              variant="toolbar"
              className="h-8 w-40"
              value={state.sortBy}
              onChange={(sortBy) => {
                const def = sorts.find((sort) => sort.key === sortBy);
                onChange({ ...state, sortBy, sortDir: def?.defaultDir ?? state.sortDir });
              }}
              options={sorts.map((sort) => ({ value: sort.key, label: sort.label }))}
            />
          </div>
          <SortDirectionButton
            direction={state.sortDir}
            onToggle={() =>
              onChange({ ...state, sortDir: state.sortDir === 'asc' ? 'desc' : 'asc' })
            }
          />
        </div>
      </div>

      <div className="mt-2.5 flex min-h-5 items-center justify-between gap-2 text-[11px] text-text-muted">
        <span className="cursor-text select-text">
          Showing {visibleCount} of {totalCount} {itemNoun}
        </span>
        {filtersActive && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-0.5 font-medium text-text-secondary hover:border-accent hover:text-accent"
          >
            <RotateCcw className="h-3 w-3" />
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
