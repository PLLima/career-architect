import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { submitShortcutLabel, useTextHistory } from './useTextHistory';

function Box({
  initial = '',
  onSubmit,
  reject = false,
}: {
  initial?: string;
  onSubmit?: () => void;
  reject?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const bindings = useTextHistory<HTMLTextAreaElement>({
    value,
    onChange: reject ? () => undefined : setValue,
    onSubmit,
  });
  return (
    <>
      <textarea aria-label="Box" {...bindings} />
      <button type="button" onClick={() => setValue((prev) => `${prev}\n[link]`)}>
        Append
      </button>
    </>
  );
}

const type = (box: HTMLElement, value: string, data: string) =>
  fireEvent.input(box, { target: { value }, inputType: 'insertText', data });
const undo = (box: HTMLElement) => fireEvent.keyDown(box, { key: 'z', ctrlKey: true });

describe('useTextHistory', () => {
  it('undoes typing word by word and redoes with every platform shortcut', () => {
    render(<Box />);
    const box = screen.getByLabelText<HTMLTextAreaElement>('Box');
    type(box, 'H', 'H');
    type(box, 'Hi', 'i');
    type(box, 'Hi ', ' ');
    type(box, 'Hi t', 't');
    type(box, 'Hi th', 'h');

    expect(undo(box)).toBe(false);
    expect(box).toHaveValue('Hi');
    expect(box.selectionStart).toBe(2);
    undo(box);
    expect(box).toHaveValue('');
    // Nothing left to undo: the shortcut is still swallowed.
    expect(undo(box)).toBe(false);
    expect(box).toHaveValue('');

    fireEvent.keyDown(box, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(box).toHaveValue('Hi');
    fireEvent.keyDown(box, { key: 'y', ctrlKey: true });
    expect(box).toHaveValue('Hi th');
    fireEvent.keyDown(box, { key: 'z', metaKey: true });
    expect(box).toHaveValue('Hi');
    fireEvent.keyDown(box, { key: 'z', metaKey: true, shiftKey: true });
    expect(box).toHaveValue('Hi th');

    // New typing clears what could be redone.
    undo(box);
    fireEvent.change(box, { target: { value: 'Hi!' } });
    fireEvent.keyDown(box, { key: 'y', ctrlKey: true });
    expect(box).toHaveValue('Hi!');

    // Other shortcuts are left to the browser.
    expect(fireEvent.keyDown(box, { key: 'a', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(box, { key: 'z', ctrlKey: true, altKey: true })).toBe(true);
  });

  it('makes changes made by the app undoable and restores the selection', () => {
    render(<Box initial="Hello" />);
    const box = screen.getByLabelText<HTMLTextAreaElement>('Box');

    fireEvent.click(screen.getByRole('button', { name: 'Append' }));
    expect(box).toHaveValue('Hello\n[link]');
    undo(box);
    expect(box).toHaveValue('Hello');
    fireEvent.keyDown(box, { key: 'y', ctrlKey: true });
    expect(box).toHaveValue('Hello\n[link]');
    undo(box);

    // Replace a selection, then undo: the selection comes back.
    box.setSelectionRange(0, 5);
    fireEvent.select(box);
    fireEvent.change(box, { target: { value: 'X' } });
    undo(box);
    expect(box).toHaveValue('Hello');
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 5]);
  });

  it('sends on Ctrl/Cmd+Enter only when a submit handler is given', () => {
    const onSubmit = vi.fn();
    const { unmount } = render(<Box onSubmit={onSubmit} />);
    const box = screen.getByLabelText('Box');
    expect(box).toHaveAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');

    expect(fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })).toBe(false);
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
    // Plain, Shift and Alt variants keep their usual meaning.
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, altKey: true })).toBe(true);
    // Keys pressed while an input method is composing are not shortcuts.
    expect(fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, isComposing: true })).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(2);
    unmount();

    render(<Box />);
    const plain = screen.getByLabelText('Box');
    expect(plain).not.toHaveAttribute('aria-keyshortcuts');
    expect(fireEvent.keyDown(plain, { key: 'Enter', ctrlKey: true })).toBe(true);
  });

  it('only moves the caret back when the parent kept the old value', () => {
    render(<Box initial="Keep" reject />);
    const box = screen.getByLabelText<HTMLTextAreaElement>('Box');
    box.setSelectionRange(1, 2);
    fireEvent.select(box);
    fireEvent.change(box, { target: { value: 'Kp' } });
    expect(box).toHaveValue('Keep');
    box.setSelectionRange(4, 4);
    expect(undo(box)).toBe(false);
    expect(box).toHaveValue('Keep');
    expect([box.selectionStart, box.selectionEnd]).toEqual([1, 2]);
  });
});

describe('submitShortcutLabel', () => {
  it('names the platform modifier', () => {
    expect(submitShortcutLabel('MacIntel')).toBe('⌘+Enter');
    expect(submitShortcutLabel('iPad')).toBe('⌘+Enter');
    expect(submitShortcutLabel('Linux x86_64')).toBe('Ctrl+Enter');
    expect(submitShortcutLabel()).toBe('Ctrl+Enter');
  });
});
