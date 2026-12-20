import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { EXPORT_PROFILE } from '../test/exportProfile';
import { createMockApi } from '../test/mockStudioApi';

async function renderApp(view: 'home' | 'studio' | 'database' = 'home') {
  render(<App api={createMockApi(undefined, EXPORT_PROFILE)} initialView={view} />);
  await waitFor(() =>
    expect(screen.getAllByText(/Ada Lovelace|Document settings|Workflow/).length).toBeGreaterThan(0),
  );
}

const alt = (digit: number, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: String(digit),
    code: `Digit${digit}`,
    altKey: true,
    ...init,
  });

const currentView = () =>
  within(screen.getByRole('navigation', { name: 'Primary app navigation' })).getByRole('button', {
    current: 'page',
  });

describe('keyboard navigation', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('opens the views with Alt and a digit, and continues there', async () => {
    await renderApp();
    expect(document.title).toBe('Main Menu · Career Architect');
    expect(screen.getByRole('button', { name: 'Career Database' })).toHaveAttribute('aria-keyshortcuts', 'Alt+3');

    alt(2);
    expect(currentView()).toHaveAccessibleName('Document Studio');
    expect(document.title).toBe('Document Studio · Career Architect');
    expect(screen.getByRole('main', { name: 'Document Studio' })).toHaveFocus();

    alt(4);
    expect(currentView()).toHaveAccessibleName('Career Intake');
    alt(3);
    expect(currentView()).toHaveAccessibleName('Career Database');
    expect(document.activeElement?.tagName).toBe('MAIN');

    // Ctrl+Alt is AltGr on Windows, and there is no ninth view.
    alt(1, { ctrlKey: true });
    alt(9);
    expect(currentView()).toHaveAccessibleName('Career Database');
  });

  it('returns to the start of the view that is already open', async () => {
    await renderApp('studio');
    screen.getByRole('button', { name: 'Keyboard shortcuts' }).focus();
    alt(2);
    expect(screen.getByRole('main', { name: 'Document Studio' })).toHaveFocus();
  });

  it('leaves Option and a digit to text fields on a Mac', async () => {
    await renderApp('studio');
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel');
    act(() => screen.getByLabelText(/Company/i).focus());
    alt(1);
    expect(currentView()).toHaveAccessibleName('Document Studio');
  });

  it('keeps the focus on a menu button that was clicked', async () => {
    const user = userEvent.setup();
    await renderApp();
    const button = screen.getByRole('button', { name: 'Career Intake' });
    await user.click(button);
    expect(button).toHaveFocus();
  });

  it('skips the header', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.tab();
    const link = screen.getByRole('button', { name: 'Skip to main content' });
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('main-menu-home')).toHaveFocus();
  });

  it('goes to the search box with "/", but not while typing', async () => {
    const user = userEvent.setup();
    await renderApp('database');
    await user.click(screen.getByRole('button', { name: /^Projects/ }));
    await user.keyboard('/');
    const search = screen.getByRole('searchbox', { name: 'Search Projects' });
    expect(search).toHaveFocus();
    expect(search).toHaveValue('');
    await user.keyboard('a/?');
    expect(search).toHaveValue('a/?');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lists the shortcuts with "?" and can turn the single keys off', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.keyboard('?');
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Open Career Intake')).toBeInTheDocument();

    // The views stay put while a dialog is open.
    alt(2);
    expect(currentView()).toHaveAccessibleName('Main Menu');

    await user.click(within(dialog).getByRole('checkbox', { name: /single-key shortcuts/ }));
    await user.keyboard('{Escape}');
    await user.keyboard('?');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('career-architect:shortcuts:v1')).toBe('{"singleKeys":false}');

    await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(screen.getByRole('checkbox', { name: /single-key shortcuts/ })).not.toBeChecked();
  });
});
