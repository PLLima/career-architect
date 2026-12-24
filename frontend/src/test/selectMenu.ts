import { fireEvent, screen, within } from '@testing-library/react';

/**
 * Pick an option from a `SelectMenu` (combobox + listbox in a portal) the way
 * a user does: open it, then click the option with the given visible label.
 */
export function chooseOption(trigger: HTMLElement, optionLabel: string | RegExp): void {
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(trigger);
  }
  const listbox = screen.getByRole('listbox');
  fireEvent.click(within(listbox).getByRole('option', { name: optionLabel }));
}

/** Current value of a `SelectMenu` trigger. */
export function selectedValue(trigger: HTMLElement): string | null {
  return trigger.getAttribute('data-value');
}

/** Chooses the country of the position or the event in the Studio's form. */
export function chooseCountry(name: string): void {
  chooseOption(screen.getByRole('button', { name: /^(Event )?Country: / }), name);
}
