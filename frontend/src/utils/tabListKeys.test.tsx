import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { handleTabListKeys } from './tabListKeys';

function Tabs() {
  const [open, setOpen] = useState('A');
  return (
    <div role="tablist" onKeyDown={handleTabListKeys}>
      {['A', 'B', 'C'].map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          aria-selected={open === name}
          tabIndex={open === name ? 0 : -1}
          onClick={() => setOpen(name)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

it('opens and focuses tabs with the arrow keys, Home and End', async () => {
  const user = userEvent.setup();
  render(<Tabs />);
  await user.tab();
  for (const [key, name] of [
    ['ArrowRight', 'B'],
    ['End', 'C'],
    ['ArrowRight', 'A'],
    ['ArrowLeft', 'C'],
    ['Home', 'A'],
    ['x', 'A'],
  ]) {
    await user.keyboard(`{${key}}`);
    const tab = screen.getByRole('tab', { name });
    expect(tab).toHaveFocus();
    expect(tab).toHaveAttribute('aria-selected', 'true');
  }
});

it('skips a tab that cannot be opened yet', async () => {
  const user = userEvent.setup();
  render(
    <div role="tablist" onKeyDown={handleTabListKeys}>
      <button type="button" role="tab" aria-selected tabIndex={0}>
        A
      </button>
      <button type="button" role="tab" aria-selected={false} tabIndex={-1} disabled>
        B
      </button>
      <button type="button" role="tab" aria-selected={false} tabIndex={-1}>
        C
      </button>
    </div>,
  );
  await user.tab();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { name: 'C' })).toHaveFocus();
});
