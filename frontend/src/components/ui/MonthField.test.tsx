import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { checkEnd, checkStart } from '../../utils/entryChecks';
import { localIsoTime } from '../../utils/localTime';
import { MonthField } from './MonthField';

function Field({
  initial = '',
  min,
  onComplete,
}: {
  initial?: string;
  min?: string;
  onComplete?: (month: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <MonthField
        label="Date"
        calendarLabel="Choose the date"
        value={value}
        check={min ? checkEnd(min) : checkStart}
        min={min}
        onChange={setValue}
        onComplete={onComplete}
      />
      <output>{value}</output>
      <button type="button">Next</button>
    </>
  );
}

const field = () => screen.getByRole('textbox', { name: 'Date' });
const openCalendar = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Choose the date' }));
  return within(screen.getByRole('dialog', { name: 'Choose the date' }));
};

describe('MonthField', () => {
  it('takes a typed month and says what is wrong only after leaving', async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.type(field(), '9/2025');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(field()).toHaveValue('9/2025');
    expect(screen.getByRole('status')).toHaveTextContent('2025-09');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(field()).toHaveValue('2025-09');

    await user.clear(field());
    await user.type(field(), '2025-13');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(field()).toHaveValue('2025-13');
    expect(field()).toHaveAccessibleDescription('Enter the month it started, such as 2025-09.');
    expect(field()).toBeInvalid();
  });

  it('offers a calendar that starts at the chosen month and gives the focus back', async () => {
    const user = userEvent.setup();
    render(<Field initial="2025-09" />);
    let calendar = await openCalendar(user);
    const chosen = calendar.getByRole('button', { name: 'September 2025' });
    expect(chosen).toHaveFocus();
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    await user.click(calendar.getByRole('button', { name: 'Previous year' }));
    await user.click(calendar.getByRole('button', { name: 'March 2024' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field()).toHaveValue('2024-03');
    expect(screen.getByRole('button', { name: 'Choose the date' })).toHaveFocus();

    calendar = await openCalendar(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field()).toHaveValue('2024-03');
    await openCalendar(user);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('works with the keyboard alone, over the end of a year', async () => {
    const user = userEvent.setup();
    render(<Field initial="2025-11" />);
    const calendar = await openCalendar(user);
    const at = (name: string) => expect(calendar.getByRole('button', { name })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    at('January 2026');
    await user.keyboard('{ArrowDown}');
    at('April 2026');
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowLeft}');
    at('September 2025');
    await user.keyboard('{End}');
    at('December 2025');
    await user.keyboard('{Home}{PageUp}');
    at('January 2024');
    await user.keyboard('{PageDown}{Enter}');
    expect(field()).toHaveValue('2025-01');
  });

  it('goes to another decade by its years', async () => {
    const user = userEvent.setup();
    render(<Field initial="2025-09" />);
    const calendar = await openCalendar(user);
    await user.click(calendar.getByRole('button', { name: '2025, choose another year' }));
    expect(calendar.getByRole('button', { name: '2025' })).toHaveFocus();
    expect(calendar.getByRole('button', { name: '2025' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(calendar.getByRole('button', { name: 'Earlier years' }));
    await user.click(calendar.getByRole('button', { name: '2009' }));
    await user.click(calendar.getByRole('button', { name: 'February 2009' }));
    expect(field()).toHaveValue('2009-02');

    // The first and the last year are the borders.
    const again = await openCalendar(user);
    await user.click(again.getByRole('button', { name: '2009, choose another year' }));
    await user.keyboard('{PageUp}'.repeat(12));
    expect(again.getByRole('button', { name: '1900' })).toHaveFocus();
    expect(again.getByRole('button', { name: 'Earlier years' })).toBeDisabled();
    await user.keyboard('{PageDown}'.repeat(20));
    expect(again.getByRole('button', { name: '2099' })).toHaveFocus();
    expect(again.getByRole('button', { name: 'Later years' })).toBeDisabled();
    await user.click(again.getByRole('button', { name: /back to the months$/ }));
    expect(again.getByRole('button', { name: 'December 2099' })).toHaveFocus();
  });

  it('does not offer an end before the start', async () => {
    const user = userEvent.setup();
    const far = `${Number(localIsoTime().slice(0, 4)) + 2}-06`;
    render(<Field min={far} />);
    const calendar = await openCalendar(user);
    // It opens at the first month that can be chosen.
    const year = far.slice(0, 4);
    expect(calendar.getByRole('button', { name: `June ${year}` })).toHaveFocus();
    const early = calendar.getByRole('button', { name: `May ${year}` });
    expect(early).toHaveAttribute('aria-disabled', 'true');
    await user.click(early);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(calendar.getByRole('button', { name: `July ${year}` }));
    expect(field()).toHaveValue(`${year}-07`);
  });

  it('tells when a month is complete: chosen, left or entered', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<Field onComplete={onComplete} />);
    await user.type(field(), '2025-1');
    // On the way to the calendar the field is not left yet.
    const calendar = await openCalendar(user);
    expect(onComplete).not.toHaveBeenCalled();
    await user.click(calendar.getByRole('button', { name: 'May 2025' }));
    expect(onComplete).toHaveBeenLastCalledWith('2025-05');
    await user.clear(field());
    await user.type(field(), 'x{Enter}');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.clear(field());
    await user.type(field(), 'Jun 2025{Enter}');
    expect(onComplete).toHaveBeenLastCalledWith('2025-06');
  });
});
