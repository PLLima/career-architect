import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { LocalizedString, ProfileLocale } from '../../api/profileTypes';
import { CountryField } from './CountrySelect';

interface FormProps {
  initial: LocalizedString;
  activeLocale?: ProfileLocale;
  onSubmit: (value: LocalizedString) => void;
}

function Form({ initial, activeLocale = 'en', onSubmit }: FormProps) {
  const [country, setCountry] = useState(initial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(country);
      }}
    >
      <CountryField
        label="Country"
        value={country}
        activeLocale={activeLocale}
        onChange={setCountry}
      />
      <button type="submit">Save</button>
    </form>
  );
}

const trigger = () => screen.getByRole('button', { name: /^Country: / });

describe('CountryField', () => {
  it('finds a country by any of its names and writes it in every language', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form initial={{}} onSubmit={onSubmit} />);
    await user.click(screen.getByText('Country'));
    const search = screen.getByRole('combobox', { name: 'Search countries' });
    await user.type(search, 'alle');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.clear(search);
    // A country whose other name starts like this comes before those that only contain it.
    await user.type(search, 'usa{Enter}');
    expect(trigger()).toHaveAccessibleName('Country: United States');
    await user.click(trigger());
    await user.type(screen.getByRole('combobox', { name: 'Search countries' }), 'brésil{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenLastCalledWith({ en: 'Brazil', fr: 'Brésil', 'pt-br': 'Brasil' });

    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: 'No country' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenLastCalledWith({ en: '', fr: '', 'pt-br': '' });
  });

  it('shows a name it does not know, and does not save it', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form initial={{ en: 'Atlantis' }} onSubmit={onSubmit} />);
    expect(trigger()).toHaveAccessibleName('Country: Atlantis');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAccessibleDescription(/^Choose a country from the list/);
    await user.keyboard('greece{Enter}');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('names the countries in the language the entry is shown in', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const country = { en: 'Germany', fr: 'Allemagne', 'pt-br': 'Alemanha' };
    const { rerender } = render(<Form initial={country} onSubmit={onSubmit} />);
    expect(trigger()).toHaveTextContent('Germany');
    rerender(<Form initial={country} activeLocale="pt-br" onSubmit={onSubmit} />);
    expect(trigger()).toHaveTextContent('Alemanha');
    rerender(<Form initial={country} activeLocale="fr" onSubmit={onSubmit} />);
    expect(trigger()).toHaveTextContent('Allemagne');

    await user.click(trigger());
    const [none, first] = screen.getAllByRole('option');
    expect(none).toHaveTextContent('Aucun pays');
    expect(first).toHaveTextContent('Afghanistan');
    expect(first.firstChild).toHaveAttribute('lang', 'fr');
    // The names in the other languages are found as well.
    await user.keyboard('spain{Enter}');
    expect(trigger()).toHaveTextContent('Espagne');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenLastCalledWith({ en: 'Spain', fr: 'Espagne', 'pt-br': 'Espanha' });
  });

  it('reads a country written in only one language', () => {
    render(<Form initial={{ en: '', 'pt-br': 'França' }} onSubmit={vi.fn()} />);
    expect(trigger()).toHaveAccessibleName('Country: France');
  });
});
