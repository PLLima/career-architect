import { fireEvent } from '@testing-library/react';

/** Fills in what an entry form still asks for, for tests about what happens after saving. */
export function fillRequired(form: HTMLElement): void {
  for (const input of form.querySelectorAll<HTMLInputElement>('input[data-checked]')) {
    if (!input.validity.valid) {
      const isMonth = input.parentElement?.querySelector('[aria-haspopup="dialog"]');
      fireEvent.change(input, { target: { value: isMonth ? '2026-01' : 'Test' } });
      fireEvent.blur(input);
    }
  }
}
