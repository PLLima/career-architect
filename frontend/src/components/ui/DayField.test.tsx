import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DayField } from './DayField';

function Field({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DayField label="Day" calendarLabel="Choose the day" value={value} onChange={setValue} />
      <output>{value}</output>
      <button type="button">Next</button>
    </>
  );
}

const field = () => screen.getByRole('textbox', { name: 'Day' });

describe('DayField', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const openCalendar = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Choose the day' }));
    return within(screen.getByRole('dialog', { name: 'Choose the day' }));
  };

  it('takes a typed day, or none, and says what is wrong after leaving', async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.type(field(), '2026/9/8');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(field()).toHaveValue('2026-09-08');

    await user.clear(field());
    await user.type(field(), '08/09/2026');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(field()).toHaveValue('08/09/2026');
    expect(field()).toHaveAccessibleDescription('Enter a day, such as 2026-09-30.');

    await user.clear(field());
    await user.type(field(), '2026-12-25');
    expect(field()).toHaveAccessibleDescription('Enter a day that is not in the future.');
    await user.clear(field());
    expect(field()).toBeValid();
  });

  it('offers the days up to today, starting with the chosen one', async () => {
    const user = userEvent.setup();
    render(<Field initial="2026-12-08" />);
    const calendar = await openCalendar(user);
    const chosen = calendar.getByRole('button', { name: 'December 8, 2026' });
    expect(chosen).toHaveFocus();
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    const tomorrow = calendar.getByRole('button', { name: 'December 25, 2026' });
    expect(tomorrow).toHaveAttribute('aria-disabled', 'true');
    await user.click(tomorrow);
    expect(screen.getByRole('status')).toHaveTextContent('2026-12-08');
    expect(calendar.getByRole('button', { name: 'Next month' })).toBeDisabled();
    await user.click(calendar.getByRole('button', { name: 'Previous month' }));
    await user.click(calendar.getByRole('button', { name: 'November 30, 2026' }));
    expect(field()).toHaveValue('2026-11-30');
    expect(screen.getByRole('button', { name: 'Choose the day' })).toHaveFocus();
  });

  it('works with the keyboard alone, over the end of a month', async () => {
    const user = userEvent.setup();
    render(<Field initial="2026-08-31" />);
    const calendar = await openCalendar(user);
    const at = (name: string) => expect(calendar.getByRole('button', { name })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    at('September 1, 2026');
    await user.keyboard('{ArrowUp}{ArrowLeft}');
    at('August 24, 2026');
    await user.keyboard('{ArrowDown}');
    at('August 31, 2026');
    await user.keyboard('{PageDown}');
    at('September 30, 2026');
    await user.keyboard('{End}');
    at('October 4, 2026');
    await user.keyboard('{Home}');
    at('September 28, 2026');
    // Not past today, whatever is pressed.
    await user.keyboard('{PageDown}'.repeat(6));
    at('December 24, 2026');
    await user.keyboard('{PageUp}x{Enter}');
    expect(field()).toHaveValue('2026-11-24');
  });
});
