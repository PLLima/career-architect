import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileLocale, ProfileSectionName } from '../../api/profileTypes';
import { ReferenceLocaleContext } from './referenceLocaleContext';
import { SectionFormFields } from './SectionModalForms';

function renderForm(
  section: ProfileSectionName,
  draft: Record<string, unknown>,
  activeLocale: ProfileLocale = 'fr',
) {
  const onSetField = vi.fn();
  const onSetNested = vi.fn();
  render(
    <ReferenceLocaleContext.Provider value="en">
      <SectionFormFields
        section={section}
        draft={draft}
        activeLocale={activeLocale}
        skills={[]}
        onSetField={onSetField}
        onSetNested={onSetNested}
      />
    </ReferenceLocaleContext.Provider>,
  );
  return { onSetField, onSetNested };
}

describe('SectionFormFields layout', () => {
  it('keeps side-by-side translated fields top-aligned when only one shows a reference', () => {
    renderForm('experiences', {
      title: { en: 'Quant Intern' },
      company: { en: 'Squarepoint' },
      location: { fr: 'Paris' },
      metadata: { showOnWebsite: true },
    });
    const company = screen.getByLabelText(/^Company \(FR\)/);
    const location = screen.getByLabelText(/^Location \(FR\)/);
    expect(screen.getByTestId('translation-ref-loc-str-company-fr')).toHaveTextContent(
      'Squarepoint',
    );
    expect(screen.queryByTestId('translation-ref-loc-str-location-fr')).not.toBeInTheDocument();

    const row = company.closest('.grid');
    expect(row).toBe(location.closest('.grid'));
    expect(row).toHaveClass('items-start');
    expect(row).not.toHaveClass('items-end');
  });

  it('lines up checkboxes that share a row with inputs', () => {
    renderForm('interests', { title: {}, description: {}, metadata: { displayOrder: 1 } });
    fireEvent.click(screen.getByRole('button', { name: /Website/ }));
    const checkboxLabel = screen.getByLabelText(/Show on website/i).closest('label');
    expect(checkboxLabel).toHaveClass('h-8', 'sm:mt-6');
    expect(checkboxLabel?.closest('.grid')).toHaveClass('items-start');
  });
});
