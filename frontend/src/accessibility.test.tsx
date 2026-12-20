import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { AppView } from './appViews';
import { accessibilityProblems } from './test/axe';
import { EXPORT_PROFILE } from './test/exportProfile';
import { createMockApi } from './test/mockStudioApi';

async function renderApp(view: AppView) {
  const api = createMockApi(undefined, EXPORT_PROFILE);
  vi.spyOn(api, 'fetchArchivedDocuments').mockResolvedValue({ resumes: [], cover_letters: [] } as never);
  render(<App api={api} initialView={view} />);
  // Every view is mounted once the profile has arrived.
  await waitFor(() => expect(api.fetchProfile).toHaveBeenCalled());
}

const sectionButtons = () =>
  within(screen.getByRole('navigation', { name: 'Database sections' })).getAllByRole('button');

describe('accessibility (WCAG 2.1 A and AA)', () => {
  it.each(['home', 'studio', 'intake', 'database'] as const)('%s has no known problem', async (view) => {
    await renderApp(view);
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the list of shortcuts', async () => {
    await renderApp('home');
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(await accessibilityProblems(screen.getByRole('dialog'))).toEqual([]);
  });

  it('has no known problem in any Career Database section or entry form', async () => {
    await renderApp('database');
    await waitFor(() => expect(screen.getAllByText(/Ada Lovelace/).length).toBeGreaterThan(0));
    const names = sectionButtons().map((button) => button.textContent ?? '');
    const problems: Record<string, string[]> = {};
    const forms: string[] = [];
    for (const [index, name] of names.entries()) {
      fireEvent.click(sectionButtons()[index]);
      problems[name] = await accessibilityProblems();
      const add = screen.queryByRole('button', { name: /^Add (?!skills)/ });
      if (add) {
        fireEvent.click(add);
        const dialog = await screen.findByRole('dialog');
        forms.push(within(dialog).getByRole('heading', { level: 2 }).textContent ?? '');
        problems[`${name} form`] = await accessibilityProblems(dialog);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Close modal' }));
      }
    }
    expect(Object.entries(problems).filter(([, found]) => found.length > 0)).toEqual([]);
    expect(names.length).toBeGreaterThanOrEqual(14);
    expect(forms.length).toBeGreaterThanOrEqual(8);
  }, 60_000);
});
