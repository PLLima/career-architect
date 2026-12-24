import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followFieldEdits } from '../utils/fieldHistory';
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

describe('useTextHistory', () => {
  let stop = () => {};
  beforeEach(() => {
    stop = followFieldEdits(document);
  });
  afterEach(() => stop());

  it('makes each change made by the app a step of its own', async () => {
    const user = userEvent.setup();
    render(<Box initial="Hello" />);
    const box = screen.getByLabelText('Box');
    const append = screen.getByRole('button', { name: 'Append' });
    await user.click(append);
    await user.click(append);
    expect(box).toHaveValue('Hello\n[link]\n[link]');
    await user.click(box);
    await user.keyboard('{Control>}z{/Control}');
    expect(box).toHaveValue('Hello\n[link]');
    await user.keyboard('{Control>}z{/Control}');
    expect(box).toHaveValue('Hello');
    await user.keyboard('{Control>}yy{/Control}');
    expect(box).toHaveValue('Hello\n[link]\n[link]');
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
    box.focus();
    box.setSelectionRange(1, 2);
    fireEvent(box, new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText' }));
    fireEvent.input(box, { target: { value: 'Kxp' }, inputType: 'insertText', data: 'x' });
    expect(box).toHaveValue('Keep');
    box.setSelectionRange(4, 4);
    expect(fireEvent.keyDown(box, { key: 'z', ctrlKey: true })).toBe(false);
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
