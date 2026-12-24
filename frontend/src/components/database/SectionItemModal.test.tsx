import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import examples from '../../../../tests/entry_examples.json';
import type { ProfileSectionName, SkillItem } from '../../api/profileTypes';
import { fillRequired } from '../../test/fillRequired';
import { chooseOption } from '../../test/selectMenu';
import { SectionItemModal } from './SectionItemModal';
import { createEmptySectionItem } from './sectionMeta';

describe('SectionItemModal', () => {
  it('closes with Escape, asking first when something was changed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <SectionItemModal
        section="skills"
        initialItem={createEmptySectionItem('skills')}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={vi.fn()}
        onClose={onClose}
      />,
    );
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('dialog', { name: 'Add Skill' })).toContainElement(
      document.activeElement as HTMLElement,
    );
    const field = screen.getAllByRole('textbox')[0];
    await user.type(field, 'Rust');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('says when a linked skill reaches a one-page resume', () => {
    render(
      <SectionItemModal
        section="projects"
        initialItem={createEmptySectionItem('projects')}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/list a skill only when an entry they show links it or names it/),
    ).toBeInTheDocument();
  });

  it.each([
    ['experiences', 'Company URL', 'companyUrl'],
    ['education', 'Institution URL', 'institutionUrl'],
    ['projects', 'Project / Repository URL', 'url'],
    ['volunteering', 'Organization URL', 'organizationUrl'],
    ['achievements', 'Proof / Project Link', 'link'],
  ] as const)('checks the link of %s before saving', async (section, label, key) => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SectionItemModal
        section={section}
        initialItem={createEmptySectionItem(section)}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    fillRequired(screen.getByTestId('section-item-modal'));
    const link = screen.getByRole('textbox', { name: label });
    await user.type(link, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(link).toHaveAccessibleDescription(/Enter a complete web address/);

    await user.clear(link);
    await user.type(link, 'example.com/ada');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ [key]: 'https://example.com/ada' }),
    );
  });

  it.each(Object.entries(examples.required))(
    'asks what an entry of %s cannot go without',
    async (section, errors) => {
      const user = userEvent.setup();
      const onSave = vi.fn();
      render(
        <SectionItemModal
          section={section as ProfileSectionName}
          initialItem={createEmptySectionItem(section as ProfileSectionName)}
          isEditing={false}
          skills={[]}
          saving={false}
          error={null}
          onSave={onSave}
          onClose={vi.fn()}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Create Entry' }));
      expect(onSave).not.toHaveBeenCalled();
      const shown = screen.getAllByRole('alert').map((alert) => alert.textContent);
      expect(shown.filter((text) => !text?.includes('month'))).toEqual(errors);
      expect(document.activeElement).toHaveAccessibleDescription(errors[0]);
      // One language is enough.
      await user.click(screen.getByRole('button', { name: 'fr' }));
      fillRequired(screen.getByTestId('section-item-modal'));
      await user.click(screen.getByRole('button', { name: 'Create Entry' }));
      expect(onSave).toHaveBeenCalledTimes(1);
    },
  );

  it('asks for the level again when the framework changes, and for the name of another', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SectionItemModal
        section="languages"
        initialItem={{ ...createEmptySectionItem('languages'), language: { en: 'Japanese' } }}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const framework = screen.getByLabelText('Framework / Standard');
    const label = () => screen.getByLabelText(/^Localized Level Label/);
    expect(label()).toHaveValue('');
    chooseOption(screen.getByLabelText(/^Proficiency Level/), 'Fluent – C1');
    expect(label()).toHaveValue('Fluent – C1');
    chooseOption(framework, 'JLPT (Japanese)');
    expect(label()).toHaveValue('');

    chooseOption(framework, 'Custom Framework');
    await user.type(label(), 'Level 3');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    const name = screen.getByLabelText('Custom Framework Name *');
    expect(name).toHaveAccessibleDescription('Enter the name of the framework.');
    expect(onSave).not.toHaveBeenCalled();
    // The name of a listed framework does not take the field away while it is typed.
    await user.type(name, 'HSK oral');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave.mock.lastCall?.[0]).toMatchObject({
      frameworkOrStandard: 'HSK oral',
      level: { en: 'Level 3' },
    });

    const native = screen.getByRole('checkbox', { name: /Native/ });
    await user.click(native);
    expect(label()).toHaveValue('Native');
    await user.click(native);
    expect(label()).toHaveValue('');
    expect(framework).toHaveTextContent('CEFR');
  });

  it('chooses the sub-category from a list, and adds one that is new', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const stored: SkillItem = {
      _id: 's1',
      category: 'hard_skill',
      subCategory: 'Data Tools',
      name: { en: 'Go' },
      metadata: { displayOrder: 1 },
    };
    render(
      <SectionItemModal
        section="skills"
        initialItem={{
          ...createEmptySectionItem('skills'),
          name: { en: 'Rust' },
          subCategory: '',
        }}
        isEditing={false}
        skills={[stored]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const group = () => screen.getByRole('button', { name: /^Sub-Category: / });
    // Opening the list is not leaving the field.
    await user.click(group());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(group()).toHaveFocus();
    expect(group()).toHaveAccessibleDescription('Choose a sub-category, or add one.');

    // A group that exists is never added a second time, however it is written.
    await user.keyboard('data tools');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Data Tools',
    ]);
    await user.keyboard('{Enter}');
    expect(group()).toHaveTextContent('Data Tools');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(group());
    await user.paste('x'.repeat(121));
    expect(screen.getByText('Use at most 120 characters.')).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    await user.clear(screen.getByRole('combobox', { name: 'Search or add a sub-category' }));
    await user.keyboard('  Quantum   Tools');
    await user.click(screen.getByRole('option', { name: 'Add “Quantum Tools”' }));
    expect(group()).toHaveTextContent('Quantum Tools');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ subCategory: 'Quantum Tools' });
  });

  it('asks for the type of an education entry that has none', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const empty = createEmptySectionItem('education');
    render(
      <SectionItemModal
        section="education"
        initialItem={{
          ...empty,
          institution: { en: 'Polytechnique' },
          degree: { en: 'Engineering' },
          timeline: { startDate: '2025-09', endDate: null },
          metadata: { ongoing: true, type: '' },
        }}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const type = screen.getByLabelText('Education Type');
    expect(type).toHaveTextContent('Choose a type');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(type).toHaveFocus();
    expect(type).toHaveAccessibleDescription('Choose the type from the list.');
    chooseOption(type, 'Certification');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ metadata: { type: 'certification' } });
  });

  it('names every choice in the language that is shown, and stores the same', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const props = {
      isEditing: false,
      skills: [],
      saving: false,
      error: null,
      onSave,
      onClose: vi.fn(),
    };
    const { unmount } = render(
      <SectionItemModal
        {...props}
        section="skills"
        initialItem={{ ...createEmptySectionItem('skills'), name: { en: 'Rust' } }}
      />,
    );
    const show = (name: string) => user.click(screen.getByRole('button', { name }));
    await show('fr');
    const category = screen.getByLabelText('Category *');
    expect(category).toHaveTextContent('Compétence technique');
    expect(category.firstChild).toHaveAttribute('lang', 'fr');
    const group = screen.getByRole('button', { name: /^Sub-Category: / });
    expect(group).toHaveTextContent('Langages de programmation');
    chooseOption(screen.getByLabelText('Proficiency Level (Optional)'), '5 (le plus élevé)');
    // The name in this language is the group that exists, not a new one.
    await user.click(group);
    await user.keyboard('outils et environnements');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    await show('pt-br');
    expect(category).toHaveTextContent('Competência técnica');
    expect(group).toHaveTextContent('Ferramentas e ambientes');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave.mock.lastCall?.[0]).toMatchObject({
      category: 'hard_skill',
      subCategory: 'Tools & Environments',
      proficiencyLevel: 5,
    });
    unmount();

    const education = render(
      <SectionItemModal
        {...props}
        section="education"
        initialItem={createEmptySectionItem('education')}
      />,
    );
    await show('fr');
    const type = screen.getByLabelText('Education Type');
    expect(type).toHaveTextContent('Diplôme');
    chooseOption(type, 'Cours de langue');
    await show('pt-br');
    expect(type).toHaveTextContent('Curso de idiomas');
    expect(screen.getByRole('button', { name: /^Country: / })).toHaveTextContent('Nenhum país');
    education.unmount();

    render(
      <SectionItemModal
        {...props}
        section="languages"
        initialItem={createEmptySectionItem('languages')}
      />,
    );
    await show('fr');
    const framework = screen.getByLabelText('Framework / Standard');
    expect(framework).toHaveTextContent('CEFR (Cadre européen commun)');
    expect(screen.getByLabelText(/^Proficiency Level/)).toHaveTextContent('Choose a level');
    chooseOption(framework, 'Aucun référentiel');
    expect(screen.getByLabelText(/^Proficiency Level/)).toHaveTextContent(
      'Choose a framework first',
    );
  });

  it('offers only the levels a skill can have, and none for a new one', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SectionItemModal
        section="skills"
        initialItem={{ ...createEmptySectionItem('skills'), name: { en: 'Rust' } }}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const level = screen.getByLabelText('Proficiency Level (Optional)');
    expect(level).toHaveTextContent('Not set');
    chooseOption(level, '5 (highest)');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ proficiencyLevel: 5 });
    chooseOption(level, 'Not set');
    await user.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ proficiencyLevel: null });
  });

  it('keeps the website panel open while a number in it is wrong', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <SectionItemModal
        section="projects"
        initialItem={{ ...createEmptySectionItem('projects'), name: { en: 'Engine' } }}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const panel = screen.getByRole('button', { name: /Portfolio Website/ });
    await user.click(panel);
    const score = screen.getByRole('spinbutton', { name: 'Priority Score' });
    await user.clear(score);
    await user.type(score, '2.5');
    await user.click(panel);
    expect(panel).toHaveAttribute('aria-expanded', 'true');
    expect(score).toHaveFocus();
    expect(score).toHaveAccessibleDescription('Enter a whole number from 0 to 999.');
    await user.clear(score);
    await user.type(score, '2');
    await user.click(panel);
    expect(panel).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes only the list of countries with Escape, even when nothing was found', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <SectionItemModal
        section="education"
        initialItem={createEmptySectionItem('education')}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={vi.fn()}
        onClose={onClose}
      />,
    );
    const country = screen.getByRole('button', { name: 'Country: No country' });
    await user.click(country);
    await user.keyboard('nowhere');
    expect(screen.getByText('No matches')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('No matches')).not.toBeInTheDocument();
    expect(country).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the dates of an entry in order, and asks for an end that is over', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SectionItemModal
        section="education"
        initialItem={createEmptySectionItem('education')}
        isEditing={false}
        skills={[]}
        saving={false}
        error={null}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const save = () => user.click(screen.getByRole('button', { name: 'Create Entry' }));
    const start = screen.getByRole('textbox', { name: /^Start Date/ });
    const end = screen.getByRole('textbox', { name: /^End Date/ });
    fillRequired(screen.getByTestId('section-item-modal'));
    await user.clear(start);
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(start).toHaveAccessibleDescription(/^Enter the month it started/);

    await user.type(start, '2025-09');
    expect(end).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Present' }));
    await save();
    expect(end).toHaveFocus();
    expect(end).toHaveAccessibleDescription(/or select Present/);
    await user.type(end, '2025-08');
    await user.type(screen.getByRole('textbox', { name: /^Coursework End/ }), '2024-01');
    await save();
    expect(screen.getAllByText('The end cannot be before the start.')).toHaveLength(2);

    // Emptying the field to write another date does not turn it into "Present".
    await user.clear(end);
    expect(end).toBeEnabled();
    await user.type(end, '6/2028');
    await user.clear(screen.getByRole('textbox', { name: /^Coursework End/ }));
    await save();
    expect(onSave.mock.calls[0][0].timeline).toEqual({
      startDate: '2025-09',
      endDate: '2028-06',
      courseworkEndDate: null,
    });
  });
});
