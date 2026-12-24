import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { WholeNumberField } from './WholeNumberField';

function setUp(initial: unknown) {
  const onChange = vi.fn();
  function Field() {
    const [value, setValue] = useState(initial);
    return (
      <WholeNumberField
        label="Display Order"
        value={value}
        min={0}
        max={999}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Field />);
  return { field: screen.getByRole('spinbutton', { name: 'Display Order' }), onChange };
}

describe('WholeNumberField', () => {
  it('keeps what is typed wrong, says so, and passes on only right numbers', async () => {
    const user = userEvent.setup();
    const { field, onChange } = setUp(12);
    expect(field).toHaveAttribute('aria-valuenow', '12');
    await user.clear(field);
    await user.type(field, '3.5');
    expect(onChange.mock.calls).toEqual([[3]]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.tab();
    expect(field).toHaveValue('3.5');
    expect(field).not.toHaveAttribute('aria-valuenow');
    expect(field).toHaveAccessibleDescription('Enter a whole number from 0 to 999.');
    await user.clear(field);
    await user.type(field, '1000');
    expect(field).toBeInvalid();
    await user.type(field, '{Backspace}');
    expect(field).toBeValid();
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('steps with the arrow keys and stops at both ends', () => {
    const { field, onChange } = setUp(998);
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(field).toHaveValue('999');
    fireEvent.change(field, { target: { value: '1200' } });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).toHaveValue('999');
    fireEvent.change(field, { target: { value: 'many' } });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).toHaveValue('0');
    expect(onChange.mock.calls.flat().every((value) => Number.isInteger(value))).toBe(true);
  });

  it('asks for a number that was never set', () => {
    const { field } = setUp(undefined);
    expect(field).toHaveValue('');
    expect(field).toBeInvalid();
  });
});
