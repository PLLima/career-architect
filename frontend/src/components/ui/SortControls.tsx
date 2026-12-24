import { useId } from 'react';
import type { BrowseState, SortDirection } from '../../utils/browse';
import { SelectMenu } from './SelectMenu';
import { SortDirectionButton } from './SortDirectionButton';

interface SortControlsProps {
  /** Sort orders to choose from; none shows nothing. */
  sorts: { key: string; label: string; defaultDir: SortDirection }[];
  state: BrowseState;
  onChange: (next: BrowseState) => void;
}

/** The order of a list. It sits next to the title of the list, above its filters. */
export function SortControls({ sorts, state, onChange }: SortControlsProps) {
  const id = useId();
  if (sorts.length === 0) {
    return null;
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <label
        htmlFor={id}
        className="cursor-text select-text whitespace-nowrap text-xs font-medium text-text-muted"
      >
        Sort by
      </label>
      <SelectMenu
        id={id}
        variant="toolbar"
        className="h-8 w-40"
        value={state.sortBy}
        onChange={(sortBy) => {
          const def = sorts.find((sort) => sort.key === sortBy);
          onChange({ ...state, sortBy, sortDir: def?.defaultDir ?? state.sortDir });
        }}
        options={sorts.map((sort) => ({ value: sort.key, label: sort.label }))}
      />
      <SortDirectionButton
        direction={state.sortDir}
        onToggle={() => onChange({ ...state, sortDir: state.sortDir === 'asc' ? 'desc' : 'asc' })}
      />
    </div>
  );
}
