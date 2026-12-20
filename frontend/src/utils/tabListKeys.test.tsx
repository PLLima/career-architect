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
