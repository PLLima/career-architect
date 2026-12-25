import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SelectMenu } from '../components/ui/SelectMenu';
import { isDialogOpen, useDialog } from './useDialog';

function Dialog({ name, onClose, canClose, children }: {
  name: string;
  onClose: () => void;
  canClose?: boolean;
  children?: React.ReactNode;
}) {
  const ref = useDialog(onClose, canClose);
  return (
    <div ref={ref} role="dialog" aria-label={name}>
      {children}
    </div>
  );
}

/** A page with a dialog that can open a second one on top of itself. */
function Page({ onClose = () => undefined }: { onClose?: (name: string) => void }) {
  const [open, setOpen] = useState<'none' | 'first' | 'both'>('none');
  return (
    <>
      <button type="button" onClick={() => setOpen('first')}>Open first</button>
      {open !== 'none' && (
        <Dialog name="First" onClose={() => { onClose('first'); setOpen('none'); }}>
          <button type="button">Close first</button>
          <input aria-label="Name" />
          <button type="button" onClick={() => setOpen('both')}>Open second</button>
        </Dialog>
      )}
      {open === 'both' && (
        <Dialog name="Second" onClose={() => { onClose('second'); setOpen('first'); }}>
          <button type="button">A</button>
          <button type="button" tabIndex={-1}>Not a stop</button>
          <input type="radio" name="choice" aria-label="One" />
          <input type="radio" name="choice" aria-label="Two" defaultChecked />
        </Dialog>
      )}
    </>
  );
}

describe('useDialog', () => {
  it('starts at the first field, keeps Tab inside and gives focus back', async () => {
    const user = userEvent.setup();
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'Open first' });
    await user.click(opener);
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(isDialogOpen()).toBe(true);

    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close first' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Open second' })).toHaveFocus();

    // Focus that got out comes back with the next Tab.
    opener.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close first' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
    expect(isDialogOpen()).toBe(false);
  });

  it('lets only the topmost dialog react', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Page onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Open first' }));
    await user.click(screen.getByRole('button', { name: 'Open second' }));

    expect(screen.getByRole('button', { name: 'A' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByLabelText('Two')).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(onClose.mock.calls).toEqual([['second']]);
    expect(screen.getByRole('button', { name: 'Open second' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onClose.mock.calls).toEqual([['second'], ['first']]);
  });

  it('holds focus when it has nothing to focus, and ignores Escape when it may not close', () => {
    const onClose = vi.fn();
    render(<Dialog name="Busy" canClose={false} onClose={onClose}>Working…</Dialog>);
    const dialog = screen.getByRole('dialog', { name: 'Busy' });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is not open any more in the very moment it leaves the page', () => {
    const seen: boolean[] = [];
    function Watched({ isOpen }: { isOpen: boolean }) {
      // Runs with the change of the page, before the dialog's own effect is cleaned up.
      useLayoutEffect(() => {
        seen.push(isDialogOpen());
      }, [isOpen]);
      return isOpen ? <Dialog name="Only" onClose={vi.fn()} /> : null;
    }
    const { rerender } = render(<Watched isOpen />);
    expect(isDialogOpen()).toBe(true);
    rerender(<Watched isOpen={false} />);
    expect(seen.at(-1)).toBe(false);
  });

  it('closes an open dropdown list before the dialog', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog name="Form" onClose={onClose}>
        <SelectMenu ariaLabel="Level" value="a" options={[{ value: 'a', label: 'A' }]} onChange={() => undefined} />
      </Dialog>,
    );
    await user.click(screen.getByRole('combobox', { name: 'Level' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
