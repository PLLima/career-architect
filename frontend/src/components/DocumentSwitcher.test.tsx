import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { type DocumentTab, DocumentSwitcher } from './DocumentSwitcher';

const tab = (overrides: Partial<DocumentTab> & Pick<DocumentTab, 'key'>): DocumentTab => ({
  label: overrides.key.toUpperCase(),
  status: 'ready',
  pageCount: 1,
  pageOverflow: false,
  compileFailed: false,
  ...overrides,
});

it('shows each document as a tab with its state and pages, and opens only finished ones', async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  render(
    <DocumentSwitcher
      activeKey="en"
      onSelect={onSelect}
      documents={[
        tab({ key: 'en' }),
        tab({ key: 'fr', pageCount: 2, pageOverflow: true }),
        tab({ key: 'pt', status: 'error', compileFailed: true }),
        tab({ key: 'de', status: 'running', pageCount: null }),
        tab({ key: 'it', status: 'queued', pageCount: null }),
      ]}
    />,
  );

  expect(screen.getByRole('tablist', { name: 'Documents' })).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'EN, ready, 1 page' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.getByRole('tab', { name: 'FR, ready, 2 pages, over the page limit' })).toBeEnabled();
  expect(screen.getByRole('tab', { name: 'PT, failed, compilation errors' })).toBeEnabled();
  // What went wrong looks like everywhere else, and too many pages like something to do.
  expect(screen.getByText('Errors')).toHaveClass('text-danger');
  expect(screen.getByText('2 pages')).toHaveClass('text-warning');
  const running = screen.getByRole('tab', { name: 'DE, in progress' });
  expect(running).toBeDisabled();
  expect(running).toHaveAttribute('title', 'Still being written');
  expect(screen.getByRole('tab', { name: 'IT, waiting' })).toBeDisabled();

  await user.click(screen.getByRole('tab', { name: /^FR/ }));
  expect(onSelect).toHaveBeenCalledWith('fr');

  // The arrow keys skip the documents still being written.
  screen.getByRole('tab', { name: /^PT/ }).focus();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { name: /^EN/ })).toHaveFocus();
  expect(onSelect).toHaveBeenLastCalledWith('en');
});

it('keeps the open tab reachable while its document is still being written', () => {
  render(
    <DocumentSwitcher
      activeKey="fr"
      onSelect={vi.fn()}
      documents={[tab({ key: 'en' }), tab({ key: 'fr', status: 'running', pageCount: null })]}
    />,
  );
  const live = screen.getByRole('tab', { name: 'FR, in progress' });
  expect(live).toBeEnabled();
  expect(live).toHaveAttribute('tabindex', '0');
});
