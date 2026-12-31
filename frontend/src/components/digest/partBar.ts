import type { AvailableFilter, BrowseState } from '../../utils/browse';

interface BarProps {
  filters: AvailableFilter[];
  state: BrowseState;
  onChange: (next: BrowseState) => void;
}

/**
 * The bar of a list whose main parts are tiles above it. It neither has a menu for them, which
 * would say the same twice, nor leaves the chosen part when its filters are cleared.
 */
export function barWithoutPart<P extends BarProps>(bar: P, key: string): P {
  const { [key]: part, ...filters } = bar.state.filters;
  return {
    ...bar,
    filters: bar.filters.filter(({ def }) => def.key !== key),
    state: { ...bar.state, filters },
    onChange: (next: BrowseState) =>
      bar.onChange(part ? { ...next, filters: { ...next.filters, [key]: part } } : next),
  };
}

/** The same list with another part of it chosen. */
export const withPart = (state: BrowseState, key: string, part: string): BrowseState => ({
  ...state,
  filters: { ...state.filters, [key]: part },
});
