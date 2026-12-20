import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Lightbox } from './Lightbox';

function Harness({ pageCount, onClose }: { pageCount?: number; onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Enlarge
      </button>
      {open && (
        <Lightbox
          title="Quant CV"
          pageCount={pageCount}
          pageSrc={(page) => `http://127.0.0.1:8000/page-${page}.png`}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

describe('Lightbox', () => {
  it('turns pages with buttons and keys, and stops at both ends', async () => {
    const user = userEvent.setup();
    render(<Harness pageCount={3} />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));

    expect(screen.getByRole('dialog', { name: 'Quant CV' })).toHaveClass('backdrop-blur-md');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByAltText('Quant CV, page 2 of 3')).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/page-2.png',
    );
    await user.keyboard('{End}{ArrowRight}');
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await user.keyboard('{PageUp}');
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    await user.keyboard('{ArrowLeft}{PageDown}{Home}a');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  });

  it('keeps focus inside and gives it back when Escape closes it', async () => {
    const user = userEvent.setup();
    render(<Harness pageCount={2} />);
    const opener = screen.getByRole('button', { name: 'Enlarge' });
    await user.click(opener);

    const close = screen.getByRole('button', { name: 'Close' });
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(next).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    opener.focus();
    await user.tab();
    expect(close).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes on a click beside the image, shows no page buttons for one image, and reports failures', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));

    const image = screen.getByAltText('Quant CV');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    fireEvent.load(image);
    expect(image).toHaveClass('opacity-100');
    await user.click(image);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.error(image);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    await user.click(screen.getByTestId('lightbox-stage'));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
