import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Keyboard } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { DialogFrame } from './DialogFrame';

describe('DialogFrame', () => {
  it('keeps the close button in the non-wrapping header row and wraps long titles', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <DialogFrame
        title="A VeryLongUnbrokenDialogTitleThatMustWrapCleanly"
        description="Extra details"
        icon={Keyboard}
        closeLabel="Close dialog"
        headerExtra={<span>EN</span>}
        onClose={onClose}
      >
        <p>Body</p>
      </DialogFrame>,
    );

    const heading = screen.getByRole('heading', { level: 2 });
    const closeButton = screen.getByRole('button', { name: 'Close dialog' });
    const headerRow = closeButton.parentElement;

    expect(heading).toHaveClass('wrap-anywhere');
    expect(closeButton).toHaveAttribute('data-dialog-close');
    expect(headerRow).not.toHaveClass('flex-wrap');
    expect(screen.getByText('EN')).toBeInTheDocument();

    await user.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
