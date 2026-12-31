import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseOption } from '../../test/selectMenu';
import type { AvailableFilter, BrowseState } from '../../utils/browse';
import { BrowseBar } from './BrowseBar';

const LABELS = ['Type', 'Status', 'Language', 'Company', 'Country'];
const FILTERS: AvailableFilter[] = [
  ...LABELS.map((label) => ({
    def: { key: label, label, allLabel: `Any ${label}` },
    options: [{ value: 'one', label: `One ${label}` }],
  })),
  { def: { key: 'from', label: 'Saved from', allLabel: '' }, options: null },
];

/** 16 px to a rem: a field takes 168 px, and 10 px lie between two of them. */
const widthFor = (fields: number) => fields * 178 - 10;

describe('BrowseBar', () => {
  let width = 0;
  const observers = new Set<() => void>();
  const settle = () => observers.forEach((update) => update());

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly update: () => void) {}
        observe() {
          observers.add(this.update);
        }
        disconnect() {
          observers.delete(this.update);
        }
      },
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, width, 32),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const resize = (fields: number) => {
    width = widthFor(fields);
    act(settle);
  };

  function setup({ fields = 0, filters = FILTERS, search = true } = {}) {
    width = fields && widthFor(fields);
    function List() {
      const [state, setState] = useState<BrowseState>({ filters: {}, sortBy: '', sortDir: 'asc' });
      const [query, setQuery] = useState('');
      return (
        <BrowseBar
          itemNoun="resumes"
          filters={filters}
          state={state}
          visibleCount={3}
          totalCount={9}
          onChange={setState}
          {...(search ? { query, onQueryChange: setQuery } : {})}
        />
      );
    }
    return render(<List />);
  }

  const shown = () =>
    [...LABELS, 'Saved from'].filter((label) => screen.queryByLabelText(label, { exact: true }));
  const moreButton = () => screen.queryByRole('button', { name: /^(More|Fewer) filters/ });
  const choose = (label: string, option: string) =>
    chooseOption(screen.getByRole('combobox', { name: label }), option);

  it('shows one line of fields and keeps the rest one click away', () => {
    setup({ fields: 4 });
    expect(shown()).toEqual(['Type', 'Status', 'Language']);
    expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(moreButton()!);
    expect(shown()).toEqual([...LABELS, 'Saved from']);
    expect(moreButton()).toHaveTextContent('Fewer filters');
    fireEvent.click(moreButton()!);
    expect(shown()).toEqual(['Type', 'Status', 'Language']);
  });

  it('follows the window, and needs no button once everything fits', () => {
    const { unmount } = setup({ fields: 7 });
    expect(shown()).toHaveLength(6);
    expect(moreButton()).not.toBeInTheDocument();
    resize(5);
    expect(shown()).toEqual(['Type', 'Status', 'Language', 'Company']);
    resize(2);
    expect(shown()).toEqual(['Type']);
    resize(1);
    expect(shown()).toEqual([]);
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    // Narrower than one field still leaves room for one.
    width = 90;
    act(settle);
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    resize(7);
    expect(shown()).toHaveLength(6);
    unmount();
    expect(observers.size).toBe(0);
  });

  it('shows everything where nothing can be measured', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    setup();
    expect(shown()).toHaveLength(6);
    expect(moreButton()).not.toBeInTheDocument();
  });

  it('keeps a filter in use on the line, and says when one is out of sight', () => {
    setup({ fields: 3 });
    fireEvent.click(moreButton()!);
    choose('Country', 'One Country');
    fireEvent.click(moreButton()!);
    expect(shown()).toEqual(['Type', 'Country']);
    // Emptied, it stays where it was used until something else is.
    choose('Country', 'Any Country');
    expect(shown()).toEqual(['Type', 'Country']);
    choose('Type', 'One Type');
    expect(shown()).toEqual(['Type', 'Status']);
    choose('Status', 'One Status');
    expect(moreButton()).toHaveTextContent(/^More filters$/);
    act(() => (document.activeElement as HTMLElement).blur());
    resize(2);
    expect(moreButton()).toHaveTextContent('More filters (1 in use)');
    resize(1);
    expect(moreButton()).toHaveTextContent('More filters (2 in use)');
  });

  it('never takes away the field somebody is in', () => {
    setup({ fields: 5 });
    screen.getByRole('combobox', { name: 'Company' }).focus();
    resize(3);
    expect(screen.getByRole('combobox', { name: 'Company' })).toHaveFocus();
    expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('clears everything and goes on in the first field', () => {
    setup({ fields: 4 });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ada' } });
    choose('Type', 'One Type');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('Any Type');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('says how many are shown in the same place, with one field or with many', () => {
    const place = () => {
      const count = within(screen.getByTestId('browse-bar')).getByRole('status');
      expect(count).toHaveTextContent('Showing 3 of 9 resumes');
      return [count.parentElement?.className, count.parentElement?.previousElementSibling?.children.length];
    };
    const { unmount } = setup({ fields: 5 });
    const [many] = place();
    unmount();
    setup({ fields: 5, filters: FILTERS.slice(0, 1), search: false });
    const [one, fields] = place();
    expect(fields).toBe(1);
    expect(one).toBe(many);
  });

  it('only announces the count when there is nothing to filter', () => {
    setup({ filters: [], search: false });
    expect(screen.queryByTestId('browse-bar')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveClass('sr-only');
  });

  it('has a search in a filter with many options, and none in a short one', () => {
    const towns = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ value: `t-${index}`, label: `Town ${index}` }));
    const def = { key: 'town', label: 'Town', allLabel: 'All towns', searchLabel: 'Search towns' };
    const { unmount } = setup({ filters: [{ def, options: towns(12) }] });
    expect(screen.getByRole('combobox', { name: 'Town' })).toBeInTheDocument();
    unmount();
    setup({ filters: [{ def, options: towns(13) }] });
    fireEvent.click(screen.getByRole('button', { name: 'Town: All towns' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search towns' }), {
      target: { value: 'town 11' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'Town 11' }));
    expect(screen.getByRole('button', { name: 'Town: Town 11' })).toBeInTheDocument();
  });
});
