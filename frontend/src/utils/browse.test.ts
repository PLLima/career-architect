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

  it('stays on a part that is empty, and drops the filters that leave nothing in it', () => {
    const notes = NOTES.filter(({ isPutAside }) => !isPutAside);
    const state = { ...START, filters: { part: 'aside', color: 'red' } };
    expect(fitToScope(CONFIG, notes, state, null).filters).toEqual({ part: 'aside' });
  });
});

describe('a filter that gives the values of its items', () => {
  it('offers the same options as one that is asked for each of them', () => {
    const [part, color] = CONFIG.filters;
    let asked = 0;
    const counted = {
      ...color,
      values: ({ color: own }: Note) => [own, own],
      matches: (note: Note, value: string) => {
        asked += 1;
        return note.color === value;
      },
    };
    const config = { ...CONFIG, filters: [part, counted] };
    const optionsOf = (from: BrowseConfig<Note, null>) =>
      availableFilters(from, NOTES, START, null).map(({ options }) => options);
    expect(optionsOf(config)).toEqual(optionsOf(CONFIG));
    expect(asked).toBe(0);
    // One color that every note has narrows nothing.
    const red = NOTES.map((note) => ({ ...note, color: 'red' }));
    expect(availableFilters(config, red, START, null)).toEqual([]);
  });
});
