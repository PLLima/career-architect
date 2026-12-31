import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileLocale, ProfileSectionName, SkillItem } from '../../api/profileTypes';
import { chooseOption } from '../../test/selectMenu';
import { ReferenceLocaleContext } from './referenceLocaleContext';
import { SectionFormFields } from './SectionModalForms';

function renderForm(
  section: ProfileSectionName,
  draft: Record<string, unknown>,
  activeLocale: ProfileLocale = 'fr',
  skills: SkillItem[] = [],
) {
  const onSetField = vi.fn();
  const onSetNested = vi.fn();
  render(
    <ReferenceLocaleContext.Provider value="en">
      <SectionFormFields
        section={section}
        draft={draft}
        activeLocale={activeLocale}
        skills={skills}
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
    const company = screen.getByLabelText(/^Company \* \(FR\)/);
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

  it.each<[ProfileSectionName, string]>([
    ['interests', 'Interests are not shown on the website, so this changes nothing there.'],
    ['experiences', ''],
    ['education', ''],
    ['projects', ''],
    ['volunteering', ''],
    ['achievements', ''],
  ])('says with the website switch of %s what it does not do', (section, note) => {
    const { onSetNested } = renderForm(section, { metadata: { showOnWebsite: true } }, 'en');
    fireEvent.click(screen.getByRole('button', { name: /Portfolio Website/ }));
    const choice = screen.getByRole('checkbox', { name: 'Show on website (pllima.com)' });
    expect(choice).toHaveAccessibleDescription(note);
    expect(screen.queryAllByText(/not shown on the website/)).toHaveLength(note ? 1 : 0);
    fireEvent.click(choice);
    expect(onSetNested).toHaveBeenCalledWith('metadata', 'showOnWebsite', false);
  });

  it('shows what it can of a draft with values of the wrong kind', () => {
    renderForm(
      'projects',
      {
        name: { en: 5, fr: 'Moteur' },
        briefDescription: 'text',
        detailedDescription: { en: 'one', fr: [1, 'Deux'] },
        techStackRefs: [3],
        timeline: 'soon',
        metadata: [],
      },
      'en',
    );
    expect(screen.getByLabelText(/^Project Name/)).toHaveValue('');
    expect(screen.getByText('(EN • 0)')).toBeInTheDocument();
    expect(screen.getByText('Linked Tech Stack Skills (0 selected)')).toBeInTheDocument();
  });

  it('lets an achievement say whether it shows a result', () => {
    const { onSetNested } = renderForm('achievements', { metadata: {} });
    const outcome = screen.getByRole('combobox', { name: /Outcome/ });
    expect(outcome).toHaveTextContent('Déduit du prix ou du rôle');
    expect(screen.getByText(/One-page resumes list results first/)).toBeInTheDocument();
    chooseOption(outcome, 'Participation seulement');
    expect(onSetNested).toHaveBeenCalledWith('metadata', 'outcome', 'participation');
  });

  it('shows the formatting hint and language pills on bullet editors', () => {
    renderForm('education', {
      institution: { en: 'Polytechnique' },
      highlights: { en: ['Top 5%'], fr: ['', ' '] },
      detailedDescription: {},
      metadata: {},
    });
    const header = screen.getByText('Highlights').parentElement as HTMLElement;
    const hint = within(header).getByText('*bold* • **italic**');
    expect(hint).toHaveAttribute('title', expect.stringMatching(/highlight text to format/));
    expect(within(header).getByTitle('English: filled')).toHaveAttribute('data-filled', 'true');
    expect(within(header).getByTitle('French: empty')).toHaveAttribute('data-filled', 'false');
    expect(within(header).getByTitle('Portuguese (Brazil): empty')).toBeInTheDocument();
    // Hint and pills sit between the title and the Add bullet button.
    const addButton = within(header).getByRole('button', { name: /Add bullet/i });
    expect(hint.compareDocumentPosition(addButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const coursework = screen.getByText('Detailed Coursework & Projects').parentElement as HTMLElement;
    expect(within(coursework).getByTitle('English: empty')).toBeInTheDocument();
  });

  it('says without color which languages are filled and which skills are linked', () => {
    const skills = [
      { _id: 's1', name: { en: 'Python' }, category: 'hard_skill' },
      { _id: 's2', name: { en: 'Docker' }, category: 'hard_skill' },
      { _id: 's3', name: { en: 'Teamwork' }, category: 'soft_skill' },
    ] as unknown as SkillItem[];
    renderForm('projects', { name: { en: 'Kite' }, techStackRefs: ['s1'] }, 'en', skills);
    const icons = (element: HTMLElement) => element.querySelectorAll('svg').length;
    expect(icons(screen.getAllByRole('img', { name: 'English: filled' })[0])).toBe(1);
    expect(icons(screen.getAllByRole('img', { name: 'French: empty' })[0])).toBe(0);
    const skill = (name: string) => screen.getByRole('button', { name });
    expect(skill('Python')).toHaveAttribute('aria-pressed', 'true');
    expect(icons(skill('Python'))).toBe(1);
    expect(icons(skill('Docker'))).toBe(0);
    // Not linked, whatever kind of skill it is, looks alike.
    expect(skill('Docker').className).toBe(skill('Teamwork').className);
  });

  it('keeps website-only copy inside the Portfolio Website panel', () => {
    const { onSetField } = renderForm('education', {
      briefDescription: { fr: 'Ingénieur' },
      metadata: { showOnWebsite: true },
    });
    expect(screen.queryByLabelText(/Brief Website Description/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Portfolio Website (pllima.com)' }));
    const panel = screen.getByTestId('modal-website-metadata');
    expect(within(panel).getByLabelText(/Show on website/)).toBeChecked();
    const brief = within(panel).getByRole('textbox', { name: /Brief Website Description \(FR\)/ });
    expect(brief).toHaveTextContent('Ingénieur');
    expect(onSetField).not.toHaveBeenCalled();
  });
});
