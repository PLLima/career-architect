import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Application } from '../../api/applicationTypes';
import { makeApplication, makeStep } from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { STAGE_ORDERS } from '../../utils/stageTrack';
import { loadStoredObject } from '../../utils/storedRecord';
import { APPLICATION_DRAFT_KEY } from '../../utils/unsavedForms';
import { StageOrderDialog } from './StageOrderDialog';

function renderDialog(application: Application = makeApplication()) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <StageOrderDialog
      application={application}
      isSaving={false}
      error={null}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { onSave, onClose, ...view };
}

const choice = (name: string) => screen.getByRole('radio', { name });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const save = () => press('Save Order');
const ownOrder = () =>
  within(screen.getByRole('group', { name: 'Your own order' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('StageOrderDialog', () => {
  it('shows every order with its stages, and starts at the one an application has', async () => {
    renderDialog();
    expect(screen.getAllByRole('radio')).toHaveLength(7);
    expect(choice('Usual order')).toBeChecked();
    expect(choice('Test first, documents later')).toHaveAccessibleDescription(
      'An exam, a work sample or an audition Test, Preparation, Documents, Interview, Offer',
    );
    expect(screen.queryByRole('group', { name: 'Your own order' })).not.toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('saves the order that was chosen, and none for the one it has by itself', () => {
    const { onSave } = renderDialog();
    fireEvent.click(choice('Interview before the test'));
    save();
    expect(onSave).toHaveBeenLastCalledWith([...STAGE_ORDERS.interview_test.stages]);
    fireEvent.click(choice('Usual order'));
    save();
    expect(onSave).toHaveBeenLastCalledWith([]);
  });

  it('knows an application that began with a test, and lets it have the usual order', () => {
    const { onSave } = renderDialog(
      makeApplication({ history: [makeStep('assessment/to_do', '2026-12-01')] }),
    );
    expect(choice('Test first, documents later')).toBeChecked();
    fireEvent.click(choice('Usual order'));
    save();
    expect(onSave).toHaveBeenLastCalledWith([...STAGE_ORDERS.usual.stages]);
  });

  it('arranges an own order without letting anybody break it', async () => {
    const { onSave } = renderDialog();
    fireEvent.click(choice('Your own order'));
    expect(ownOrder()).toEqual(['Preparation', 'Documents', 'Test', 'Interview', 'Offer']);
    for (const name of [
      'Move Preparation up',
      'Move Preparation down',
      'Remove Preparation',
      'Move Documents up',
      'Remove Documents',
      'Move Interview down',
      'Move Offer up',
      'Move Offer down',
      'Remove Offer',
    ]) {
      expect(button(name)).toBeDisabled();
    }
    expect(await accessibilityProblems()).toEqual([]);

    // The keyboard stays on a button that still does something.
    press('Remove Test');
    expect(button('Add Test')).toHaveFocus();
    press('Add Checks');
    expect(button('Move Checks up')).toHaveFocus();
    press('Move Checks up');
    press('Move Checks up');
    press('Move Checks up');
    expect(button('Move Checks up')).toBeDisabled();
    expect(button('Move Checks down')).toHaveFocus();
    press('Move Interview up');
    press('Move Interview down');
    expect(ownOrder()).toEqual(['Checks', 'Preparation', 'Documents', 'Interview', 'Offer']);
    save();
    expect(onSave).toHaveBeenLastCalledWith([
      'checks',
      'preparation',
      'documents',
      'interview',
      'offer',
    ]);
  });

  it('shows an order that is arranged by hand, and names one that is common', () => {
    const own = makeApplication({ stage_order: ['preparation', 'documents', 'checks', 'offer'] });
    const { unmount } = renderDialog(own);
    expect(choice('Your own order')).toBeChecked();
    expect(ownOrder()).toEqual(['Preparation', 'Documents', 'Checks', 'Offer']);
    unmount();
    renderDialog(makeApplication({ stage_order: [...STAGE_ORDERS.no_interview.stages] }));
    expect(choice('No interview')).toBeChecked();
  });

  it('keeps the choice until it is saved or dropped', () => {
    const first = renderDialog();
    fireEvent.click(choice('Your own order'));
    press('Remove Interview');
    first.unmount();
    const { onClose } = renderDialog();
    expect(screen.getByText(/^Your changes from last time are back/)).toBeInTheDocument();
    expect(ownOrder()).toEqual(['Preparation', 'Documents', 'Test', 'Offer']);
    press('Cancel');
    expect(onClose).toHaveBeenCalledOnce();
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
  });

  it.each([['offer'], ['preparation', 'documents', 'party', 'offer'], []])(
    'does not use a kept order that is none: %j',
    (...own) => {
      window.localStorage.setItem(
        APPLICATION_DRAFT_KEY,
        JSON.stringify({ kind: 'stages', id: 'a-1', draft: { choice: 'own', own } }),
      );
      renderDialog();
      expect(ownOrder()).toEqual(['Preparation', 'Documents', 'Test', 'Interview', 'Offer']);
    },
  );
});
