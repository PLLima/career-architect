import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
