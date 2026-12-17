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
    const listbox = screen.getByRole('listbox');
    expect(listbox.style.bottom).not.toBe('');
    expect(listbox.style.top).toBe('');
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
});
