import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { accessibilityProblems } from '../../test/axe';
import { Lightbox } from './Lightbox';

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>
        Enlarge
      </button>
      {open && (
        <Lightbox
          title="Photo"
          src="http://127.0.0.1:8000/photo.png"
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        />
      )}
    </main>
  );
}

describe('Lightbox', () => {
  it('closes on a click beside the picture, and reports one that cannot be loaded', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));

    const image = screen.getByAltText('Photo');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(image).toHaveClass('opacity-0');
    fireEvent.load(image);
    expect(image).toHaveClass('opacity-100');
    expect(await accessibilityProblems()).toEqual([]);
    await user.click(image);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.error(image);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    await user.click(screen.getByTestId('lightbox-stage'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('gives the focus back when Escape closes it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Enlarge' });
    await user.click(opener);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
