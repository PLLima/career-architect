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
});
