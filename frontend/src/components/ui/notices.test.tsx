import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RestoredWorkNotice } from '../RestoredWorkNotice';
import { LocalSaveNotice } from './LocalSaveNotice';
import { RestoredDraftNote } from './RestoredDraftNote';

const SAVED = {
  mode: 'browser_download' as const,
  destinationDir: '',
  savedFiles: ['resume.pdf'],
  count: 1,
  labels: ['Resume'],
};

describe('notices that only inform', () => {
  it.each([
    [
      'work of the last session',
      <RestoredWorkNotice
        key="work"
        parts={['the job details']}
        place="Document Studio"
        staying="Saved documents stay."
        onDiscard={vi.fn()}
        onDismiss={vi.fn()}
      />,
    ],
    ['a form with what was typed', <RestoredDraftNote key="draft" />],
    [
      'a file that was saved',
      <LocalSaveNotice key="save" result={SAVED} error={null} onDismiss={vi.fn()} />,
    ],
  ])('are not blue, which means that something is under way: %s', (_, notice) => {
    const { container } = render(notice);
    const status = screen.getByRole('status');
    expect(status.querySelector('svg')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/sky-|text-info/);
  });

  it('stay red when a file could not be saved, and can be dismissed', () => {
    const onDismiss = vi.fn();
    render(<LocalSaveNotice result={null} error="The folder is full." onDismiss={onDismiss} />);
    expect(screen.getByRole('alert')).toHaveClass('text-danger');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss save error' }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
