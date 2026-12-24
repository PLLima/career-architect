import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { followFieldEdits } from './fieldHistory';

function Fields({ initial = '' }: { initial?: string }) {
  const [name, setName] = useState(initial);
  const [notes, setNotes] = useState('');
  return (
    <>
      <input aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} />
      <button type="button" onClick={() => setName((text) => `https://${text}`)}>
        Correct
      </button>
      <textarea
        aria-label="Notes"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
      <input
        aria-label="Digits"
        defaultValue=""
        onInput={(event) => {
          event.currentTarget.value = event.currentTarget.value.replace(/\D/g, '');
        }}
      />
      <input aria-label="Agreed" type="checkbox" />
      <input aria-label="Locked" readOnly value="locked" />
    </>
  );
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

describe('undo and redo in plain text fields', () => {
  let stop = () => {};
  beforeEach(() => {
    stop = followFieldEdits(document);
  });
  afterEach(() => stop());

  it('goes back and forward word by word, with the keys of every system', async () => {
    const user = userEvent.setup();
    render(<Fields />);
    const name = field('Name');
    await user.type(name, 'Ada Lovelace');
    await user.keyboard('{Control>}z{/Control}');
    expect(name).toHaveValue('Ada');
    expect(name.selectionStart).toBe(3);
    await user.keyboard('{Control>}z{/Control}');
    expect(name).toHaveValue('');
    // Nothing is left, and the system's own undo stays out of it.
    expect(fireEvent.keyDown(name, { key: 'z', ctrlKey: true })).toBe(false);
    expect(name).toHaveValue('');

    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(name).toHaveValue('Ada');
    await user.keyboard('{Control>}y{/Control}');
    expect(name).toHaveValue('Ada Lovelace');
    await user.keyboard('{Meta>}z{/Meta}');
    expect(name).toHaveValue('Ada');
    await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}');
    expect(name).toHaveValue('Ada Lovelace');

    // Typing after an undo ends what could be redone.
    await user.keyboard('{Control>}z{/Control}');
    fireEvent.input(name, { target: { value: 'Ada!' }, inputType: 'insertText', data: '!' });
    await user.keyboard('{Control>}y{/Control}');
    expect(name).toHaveValue('Ada!');
  });

  it('keeps one history per field, and leaves other keys and controls alone', async () => {
    const user = userEvent.setup();
    render(<Fields />);
    await user.type(field('Name'), 'Ada');
    await user.type(field('Notes'), 'First{Enter}');
    await user.keyboard('{Control>}z{/Control}');
    expect(field('Notes')).toHaveValue('First');
    expect(field('Name')).toHaveValue('Ada');
    await user.click(field('Name'));
    await user.keyboard('{Control>}z{/Control}');
    expect(field('Name')).toHaveValue('');

    expect(fireEvent.keyDown(field('Name'), { key: 'a', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(field('Name'), { key: 'z', ctrlKey: true, altKey: true })).toBe(true);
    for (const name of ['Agreed', 'Locked']) {
      field(name).focus();
      expect(fireEvent.keyDown(field(name), { key: 'z', ctrlKey: true })).toBe(true);
    }
    const composing = { key: 'z', ctrlKey: true, isComposing: true };
    expect(fireEvent.keyDown(field('Name'), composing)).toBe(true);
  });

  it('undoes what the app wrote into a field, and brings a replaced selection back', async () => {
    const user = userEvent.setup();
    render(<Fields initial="ada.dev" />);
    const name = field('Name');
    await user.click(name);
    await user.click(screen.getByRole('button', { name: 'Correct' }));
    await user.click(name);
    await user.keyboard('{Control>}z{/Control}');
    expect(name).toHaveValue('ada.dev');
    await user.keyboard('{Control>}y{/Control}');
    expect(name).toHaveValue('https://ada.dev');

    name.setSelectionRange(0, 8);
    await user.paste('www.');
    expect(name).toHaveValue('www.ada.dev');
    await user.keyboard('{Control>}z{/Control}');
    expect(name).toHaveValue('https://ada.dev');
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 8]);
  });

  it('follows a field that corrects what is typed', async () => {
    const user = userEvent.setup();
    render(<Fields />);
    const digits = field('Digits');
    await user.type(digits, '1 a');
    await user.paste('2b');
    expect(digits).toHaveValue('12');
    // Each step is the corrected text, never what was refused.
    await user.keyboard('{Control>}z{/Control}');
    expect(digits).toHaveValue('1');
    await user.keyboard('{Control>}z{/Control}');
    expect(digits).toHaveValue('');
  });

  it('answers the Edit menu of the system', async () => {
    const user = userEvent.setup();
    render(<Fields />);
    const name = field('Name');
    await user.type(name, 'Ada');
    const command = (inputType: string) =>
      fireEvent(
        name,
        new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType }),
      );
    expect(command('historyUndo')).toBe(false);
    expect(name).toHaveValue('');
    expect(command('historyRedo')).toBe(false);
    expect(name).toHaveValue('Ada');
  });

  it('stops when it is told to', async () => {
    const user = userEvent.setup();
    render(<Fields />);
    stop();
    await user.type(field('Name'), 'Ada');
    expect(fireEvent.keyDown(field('Name'), { key: 'z', ctrlKey: true })).toBe(true);
    expect(field('Name')).toHaveValue('Ada');
  });
});
