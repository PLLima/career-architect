import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
});
