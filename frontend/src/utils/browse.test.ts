import { describe, expect, it } from 'vitest';
import {
  type BrowseConfig,
  type BrowseState,
  availableFilters,
  availableSorts,
  browseItems,
  defaultState,
  distinctOptions,
  fitToScope,
} from './browse';

interface Note {
  title: string;
  color: string;
  isPutAside: boolean;
}

const NOTES: Note[] = [
  { title: 'A', color: 'red', isPutAside: false },
  { title: 'B', color: 'blue', isPutAside: false },
  { title: 'C', color: 'green', isPutAside: true },
];
const CONFIG: BrowseConfig<Note, null> = {
  filters: [
    {
      key: 'part',
      label: 'Part',
      allLabel: 'Notes',
      scope: true,
      unset: ({ isPutAside }) => !isPutAside,
      options: () => [{ value: 'aside', label: 'Put aside' }],
      matches: ({ isPutAside }) => isPutAside,
    },
    {
      key: 'color',
      label: 'Color',
      allLabel: 'All colors',
      options: (notes) => distinctOptions(notes, ({ color }) => [{ value: color, label: color }]),
      matches: ({ color }, value) => color === value,
    },
  ],
  sorts: [{ key: 'title', label: 'Title', value: ({ title }) => title, defaultDir: 'asc' }],
};
const START = defaultState(CONFIG);
const withPart = (part: string): BrowseState => ({ ...START, filters: { part } });
const titles = (state: BrowseState) =>
  browseItems(CONFIG, NOTES, state, null).map(({ title }) => title);
const colors = (state: BrowseState) =>
  availableFilters(CONFIG, NOTES, state, null)
    .find(({ def }) => def.key === 'color')
    ?.options?.map(({ value }) => value);

describe('a list with entries that are put aside', () => {
  it('shows them only when they are asked for', () => {
    expect(titles(START)).toEqual(['A', 'B']);
    expect(titles(withPart('aside'))).toEqual(['C']);
  });

  it('offers no choice and no order that only they have', () => {
    expect(colors(START)).toEqual(['blue', 'red']);
    expect(availableSorts(CONFIG, NOTES, withPart('aside'), null)).toEqual([]);
  });

  it('drops a filter that leaves nothing when the part changes', () => {
    const state = { ...START, filters: { part: '', color: 'green' } };
    expect(fitToScope(CONFIG, NOTES, state, null).filters).toEqual({});
  });
});
