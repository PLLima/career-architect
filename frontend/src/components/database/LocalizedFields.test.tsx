import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { LocalizedArray, LocalizedString, ProfileLocale } from '../../api/profileTypes';
import { followFieldEdits } from '../../utils/fieldHistory';
import { LocalizedArrayEditor, LocalizedStringInput } from './LocalizedFields';
import { ReferenceLocaleContext } from './referenceLocaleContext';

function withDefaultLocale(locale: ProfileLocale, node: ReactNode) {
  return <ReferenceLocaleContext.Provider value={locale}>{node}</ReferenceLocaleContext.Provider>;
}

describe('LocalizedStringInput translation reference', () => {
  it('shows the default-language text under the field being translated', () => {
    render(
      withDefaultLocale(
        'en',
        <LocalizedStringInput
          label="Interest Title"
          value={{ en: 'Competitive *chess*', fr: '' }}
          onChange={vi.fn()}
          activeLocale="fr"
          richText
        />,
      ),
    );
    const reference = screen.getByTestId('translation-ref-loc-str-interest-title-fr');
    expect(reference).toHaveAttribute('lang', 'en');
    expect(reference).toHaveTextContent(/^Translation reference in EN: EN\s*Competitive chess$/);
    expect(reference.querySelector('strong')?.textContent).toBe('chess');
    expect(reference).toHaveClass('cursor-text', 'select-text');
  });

  it('hides the reference on the default language, when disabled, or with nothing to show', () => {
    const value: LocalizedString = { en: 'Chess', fr: 'Échecs' };
    const { rerender } = render(
      withDefaultLocale(
        'en',
        <LocalizedStringInput label="Title" value={value} onChange={vi.fn()} activeLocale="en" />,
      ),
    );
    expect(screen.queryByTestId(/translation-ref/)).not.toBeInTheDocument();

    rerender(
      withDefaultLocale(
        'en',
        <LocalizedStringInput label="Title" value={value} onChange={vi.fn()} activeLocale="fr" disabled />,
      ),
    );
    expect(screen.queryByTestId(/translation-ref/)).not.toBeInTheDocument();

    rerender(
      withDefaultLocale(
        'en',
        <LocalizedStringInput label="Title" value={{}} onChange={vi.fn()} activeLocale="fr" />,
      ),
    );
    expect(screen.queryByTestId(/translation-ref/)).not.toBeInTheDocument();
  });

  it('never undoes into the text of another language', async () => {
    onTestFinished(followFieldEdits(document));
    const user = userEvent.setup();
    function Title({ locale }: { locale: ProfileLocale }) {
      const [value, setValue] = useState<LocalizedString>({ en: 'Chess' });
      return (
        <LocalizedStringInput
          label="Title"
          value={value}
          onChange={setValue}
          activeLocale={locale}
        />
      );
    }
    const { rerender } = render(<Title locale="en" />);
    await user.type(screen.getByLabelText('Title (EN)'), '!');
    rerender(<Title locale="fr" />);
    await user.click(screen.getByLabelText('Title (FR)'));
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByLabelText('Title (FR)')).toHaveValue('');
    rerender(<Title locale="en" />);
    expect(screen.getByLabelText('Title (EN)')).toHaveValue('Chess!');
  });

  it('follows the profile default language and keeps plain fields plain', () => {
    render(
      withDefaultLocale(
        'pt-br',
        <LocalizedStringInput
          label="Description"
          value={{ en: 'English *text*', 'pt-br': 'Texto em\nduas linhas' }}
          onChange={vi.fn()}
          activeLocale="fr"
          multiline
        />,
      ),
    );
    const reference = screen.getByTestId('translation-ref-loc-str-description-fr');
    expect(reference).toHaveAttribute('lang', 'pt-br');
    expect(reference).toHaveClass('whitespace-pre-line');
    expect(reference.querySelector('strong')).toBeNull();
  });
});

function BulletsHarness({ initial, active }: { initial: LocalizedArray; active: ProfileLocale }) {
  const [value, setValue] = useState(initial);
  return (
    <LocalizedArrayEditor label="Highlights" value={value} onChange={setValue} activeLocale={active} />
  );
}

describe('LocalizedArrayEditor translation reference', () => {
  it('pairs each bullet with its default-language counterpart and lists the rest', async () => {
    const user = userEvent.setup();
    render(
      withDefaultLocale(
        'en',
        <BulletsHarness
          active="fr"
          initial={{
            en: ['Built *Kafka* pipelines', '', 'Mentored **3** interns'],
            fr: ['Construit des pipelines Kafka'],
          }}
        />,
      ),
    );
    const first = screen.getByTestId('translation-ref-highlights-1');
    expect(first).toHaveAttribute('lang', 'en');
    expect(first.querySelector('strong')?.textContent).toBe('Kafka');

    // Blank reference bullets are skipped; untranslated ones are listed below.
    const remaining = screen.getByTestId('translation-ref-remaining');
    expect(remaining).toHaveTextContent('Still to translate from EN');
    expect(screen.queryByTestId('translation-ref-remaining-2')).not.toBeInTheDocument();
    expect(screen.getByTestId('translation-ref-remaining-3')).toHaveTextContent('Mentored 3 interns');

    await user.click(screen.getByRole('button', { name: /Add bullet/i }));
    await user.click(screen.getByRole('button', { name: /Add bullet/i }));
    expect(screen.getByTestId('translation-ref-highlights-3')).toHaveTextContent('Mentored 3 interns');
    expect(screen.queryByTestId('translation-ref-remaining')).not.toBeInTheDocument();
  });

  it('shows no references while editing the filled default language', () => {
    render(
      withDefaultLocale(
        'en',
        <BulletsHarness active="en" initial={{ en: ['One'], fr: ['Un', 'Deux'] }} />,
      ),
    );
    expect(screen.queryByTestId(/translation-ref/)).not.toBeInTheDocument();
  });
});
