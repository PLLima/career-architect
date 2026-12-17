import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SimilarEntry } from '../../api/profileTypes';
import { DuplicateEntryDialog } from './DuplicateEntryDialog';

const CHESS: SimilarEntry = { item_id: 'int-1', label: 'Chess', score: 1, identical: true };
const ENGINE: SimilarEntry = {
  item_id: 'proj-1',
  label: 'Difference Engine',
  score: 0.91,
  identical: false,
};
const ENGINE_2: SimilarEntry = {
  item_id: 'proj-2',
  label: 'Difference Engine 2',
  score: 0.84,
  identical: false,
};

function renderDialog(matches: SimilarEntry[], withOpenExisting = true) {
  const handlers = {
    onUpdate: vi.fn(),
    onAddAnyway: vi.fn(),
    onOpenExisting: vi.fn(),
    onClose: vi.fn(),
  };
  render(
    <DuplicateEntryDialog
      sectionLabel="Projects"
      matches={matches}
      onUpdate={handlers.onUpdate}
      onAddAnyway={handlers.onAddAnyway}
      onOpenExisting={withOpenExisting ? handlers.onOpenExisting : undefined}
      onClose={handlers.onClose}
    />,
  );
  return handlers;
}

describe('DuplicateEntryDialog', () => {
  it('explains that an identical entry was not saved', async () => {
    const user = userEvent.setup();
    const handlers = renderDialog([CHESS, ENGINE]);
    const dialog = screen.getByRole('alertdialog', { name: 'Already in Projects' });
    expect(dialog).toHaveTextContent('“Chess” has exactly this content, so nothing was saved.');
    expect(screen.queryByRole('button', { name: 'Add as new' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open existing entry' }));
    expect(handlers.onOpenExisting).toHaveBeenCalledWith(CHESS);
    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('hides "Open existing entry" when there is nowhere to open it', () => {
    renderDialog([CHESS], false);
    expect(screen.queryByRole('button', { name: 'Open existing entry' })).not.toBeInTheDocument();
  });

  it('offers to update a single similar entry, add a new one, or cancel', async () => {
    const user = userEvent.setup();
    const handlers = renderDialog([ENGINE]);
    const dialog = screen.getByRole('dialog', { name: 'A similar entry is already in Projects' });
    expect(dialog).toHaveTextContent('“Difference Engine” looks like the entry you are adding.');
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review & update it' }));
    expect(handlers.onUpdate).toHaveBeenCalledWith(ENGINE);
    await user.click(screen.getByRole('button', { name: 'Add as new' }));
    expect(handlers.onAddAnyway).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('lets the user choose which of several similar entries to update', async () => {
    const user = userEvent.setup();
    const handlers = renderDialog([ENGINE, ENGINE_2]);
    expect(screen.getByRole('dialog')).toHaveTextContent('These entries look like the one you are adding.');
    const first = screen.getByRole('radio', { name: /Difference Engine 91% alike/ });
    const second = screen.getByRole('radio', { name: /Difference Engine 2 84% alike/ });
    expect(first).toBeChecked();
    await user.click(second);
    expect(second).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Review & update it' }));
    expect(handlers.onUpdate).toHaveBeenCalledWith(ENGINE_2);
  });

  it('closes on Escape without letting the key reach the dialogs below', () => {
    const handlers = renderDialog([ENGINE]);
    const below = vi.fn();
    document.addEventListener('keydown', below);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(handlers.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    // Only the Enter press reached the listener below the dialog.
    expect(below).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', below);
  });
});
