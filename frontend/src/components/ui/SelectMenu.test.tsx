import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SelectOption, SelectMenu } from './SelectMenu';

const FRUITS: SelectOption[] = [
  { value: '', label: 'All fruit' },
  { value: 'apple', label: 'Apple' },
  { value: 'apricot', label: 'Apricot' },
  { value: 'banana', label: 'Banana', disabled: true },
  { value: 'cherry', label: 'Cherry' },
];

function Harness({
  onChange = vi.fn(),
  initial = '',
  disabled = false,
}: {
  onChange?: (value: string) => void;
  initial?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="fruit">Fruit</label>
      <SelectMenu
        id="fruit"
        value={value}
        options={FRUITS}
        disabled={disabled}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <button type="button">Outside</button>
    </>
  );
}

const trigger = () => screen.getByRole('combobox', { name: 'Fruit' });
const key = (name: string) => fireEvent.keyDown(trigger(), { key: name });

describe('SelectMenu', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens a listbox named by its label and picks options with the mouse', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger()).toHaveTextContent('All fruit');

    fireEvent.click(trigger());
    const listbox = screen.getByRole('listbox', { name: 'Fruit' });
    expect(listbox).toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-controls', listbox.id);
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(options[1]).toHaveClass('cursor-pointer');
    expect(options[3]).toHaveAttribute('aria-disabled', 'true');
    expect(options[3]).toHaveClass('cursor-not-allowed');

    fireEvent.click(options[3]);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.mouseEnter(options[4]);
    expect(trigger()).toHaveAttribute('aria-activedescendant', options[4].id);
    fireEvent.click(options[4]);
    expect(onChange).toHaveBeenCalledWith('cherry');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveAttribute('data-value', 'cherry');
    expect(trigger()).toHaveFocus();

    // Re-picking the current value does not report a change; toggling closes.
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('option', { name: 'Cherry' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(trigger());
    fireEvent.click(trigger());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('supports arrows, Home/End, Enter/Space, Escape, Tab and skips disabled options', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial="apricot" />);
    const activeLabel = () =>
      document.getElementById(trigger().getAttribute('aria-activedescendant') ?? '')
        ?.textContent;

    key('ArrowDown');
    expect(activeLabel()).toBe('Apricot');
    key('ArrowDown');
    expect(activeLabel()).toBe('Cherry');
    key('ArrowDown');
    expect(activeLabel()).toBe('Cherry');
    key('ArrowUp');
    expect(activeLabel()).toBe('Apricot');
    key('Home');
    expect(activeLabel()).toBe('All fruit');
    key('End');
    expect(activeLabel()).toBe('Cherry');
    key('Enter');
    expect(onChange).toHaveBeenLastCalledWith('cherry');

    key(' ');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    key('Escape');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    key('ArrowUp');
    key('Tab');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    key('Enter');
    key('ArrowUp');
    key(' ');
    expect(onChange).toHaveBeenLastCalledWith('apricot');
    // Unhandled keys while open are ignored.
    key('Enter');
    key('F2');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('jumps by typed prefix when closed or open', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    key('c');
    expect(onChange).toHaveBeenLastCalledWith('cherry');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    // Like a native select, the first match after the current option wins
    // and further keystrokes refine the typed prefix.
    key('a');
    expect(onChange).toHaveBeenLastCalledWith('');
    key('p');
    expect(onChange).toHaveBeenLastCalledWith('apple');
    key('r');
    expect(onChange).toHaveBeenLastCalledWith('apricot');
    key('z');
    expect(onChange).toHaveBeenCalledTimes(4);
    // Modifier shortcuts are not type-ahead.
    fireEvent.keyDown(trigger(), { key: 'a', ctrlKey: true });
    expect(onChange).toHaveBeenCalledTimes(4);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    key('ArrowDown');
    key('a');
    expect(document.getElementById(trigger().getAttribute('aria-activedescendant') ?? ''))
      .toHaveTextContent('All fruit');
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it('closes on outside clicks, stays closed when disabled, and flips above near the bottom', () => {
    const { unmount } = render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.mouseDown(screen.getByRole('listbox'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({
        top: window.innerHeight - 40,
        bottom: window.innerHeight - 8,
        left: 10,
        right: 210,
        width: 200,
        height: 32,
        x: 10,
        y: window.innerHeight - 40,
        toJSON: () => ({}),
      });
    fireEvent.click(trigger());
    const popover = screen.getByRole('listbox').parentElement as HTMLElement;
    expect(popover.style.bottom).not.toBe('');
    expect(popover.style.top).toBe('');
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    rect.mockRestore();
    unmount();

    render(<Harness disabled />);
    expect(trigger()).toBeDisabled();
    key('ArrowDown');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('renders an empty trigger for unknown values and never opens without options', () => {
    const onChange = vi.fn();
    render(
      <SelectMenu ariaLabel="Empty" value="x" options={[]} onChange={onChange} variant="toolbar" />,
    );
    const empty = screen.getByRole('combobox', { name: 'Empty' });
    expect(empty).toHaveTextContent('');
    expect(empty).toHaveClass('bg-surface-elevated');
    fireEvent.click(empty);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  describe('with a search field', () => {
    const COUNTRIES: SelectOption[] = [
      { value: 'ZA', label: 'South Africa', detail: '+27' },
      { value: 'CW', label: 'Curaçao', detail: '+599' },
      { value: 'FR', label: 'France', detail: '+33' },
      { value: 'GF', label: 'French Guiana', detail: '+594' },
    ];

    function setup(initial = '') {
      const onChange = vi.fn();
      function Searchable() {
        const [value, setValue] = useState(initial);
        return (
          <>
            <SelectMenu
              value={value}
              options={COUNTRIES}
              ariaLabel="Country"
              placeholder="Choose one"
              searchLabel="Search countries"
              onChange={(next) => {
                setValue(next);
                onChange(next);
              }}
            />
            <input aria-label="Next field" />
          </>
        );
      }
      render(<Searchable />);
      const button = screen.getByRole('button', { name: /^Country: / });
      const type = (text: string) =>
        fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });
      const shown = () => screen.queryAllByRole('option').map((option) => option.textContent);
      return { onChange, button, type, shown };
    }

    it('finds options by name, code and detail, without accents, best matches first', () => {
      const { button, type, shown, onChange } = setup();
      expect(button).toHaveAccessibleName('Country: Choose one');
      fireEvent.click(button);
      expect(shown()).toHaveLength(4);
      type('fr');
      expect(shown()).toEqual(['France+33', 'French Guiana+594', 'South Africa+27']);
      type('curacao');
      expect(shown()).toEqual(['Curaçao+599']);
      type('+59');
      expect(shown()).toEqual(['Curaçao+599', 'French Guiana+594']);
      type('nowhere');
      expect(shown()).toEqual([]);
      expect(screen.getByRole('status')).toHaveTextContent('No matches');
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
      expect(onChange).not.toHaveBeenCalled();
    });

    it('follows its button when the layout settles after the window was resized', () => {
      let settle: () => void = () => {};
      const disconnect = vi.fn();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            settle = callback;
          }
          observe() {}
          disconnect() {
            disconnect();
          }
        },
      );
      try {
        const { button } = setup();
        fireEvent.click(button);
        vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 100, 200, 32));
        act(() => settle());
        expect(screen.getByRole('dialog', { name: 'Country' })).toHaveStyle({
          left: '40px',
          top: '136px',
        });
        fireEvent.click(button);
        expect(disconnect).toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('is worked with the keyboard and gives the focus back', () => {
      const { button, onChange } = setup('FR');
      expect(button).toHaveAccessibleName('Country: France (+33)');
      button.focus();
      // Typing on the closed menu starts the search.
      fireEvent.keyDown(button, { key: 's' });
      const search = screen.getByRole('combobox', { name: 'Search countries' });
      expect(search).toHaveFocus();
      expect(search).toHaveValue('s');
      const active = screen.getByRole('option', { name: /South Africa/ });
      expect(search).toHaveAttribute('aria-activedescendant', active.id);
      // These move inside the search field instead of the list.
      expect(fireEvent.keyDown(search, { key: 'Home' })).toBe(true);
      expect(fireEvent.keyDown(search, { key: ' ' })).toBe(true);
      fireEvent.keyDown(search, { key: 'Enter' });
      expect(onChange).toHaveBeenCalledWith('ZA');
      expect(button).toHaveFocus();
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

      fireEvent.click(button);
      expect(screen.getByRole('combobox')).toHaveValue('');
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
      expect(button).toHaveFocus();
      fireEvent.click(button);
      // Tab goes on from the menu, not from the end of the page.
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Tab' });
      expect(button).toHaveFocus();
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
  });
});
