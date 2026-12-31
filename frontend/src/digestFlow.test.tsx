import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApiError } from './api/client';
import type { LookEvent } from './api/digestTypes';
import type { AppView } from './appViews';
import { makeApplication } from './test/applications';
import { makeDigest, makeFoundJob, makeProgress } from './test/digest';
import { createMockApi } from './test/mockStudioApi';

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

function renderApp(view: AppView) {
  const api = createMockApi();
  const fetchDigest = vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest());
  vi.spyOn(api, 'fetchApplications').mockResolvedValue([makeApplication()]);
  render(<App api={api} initialView={view} />);
  return { api, fetchDigest };
}

describe('the Job Digest in the app', () => {
  it('opens from the Main Menu and by keyboard, and asks for nothing before', async () => {
    const { fetchDigest } = renderApp('home');
    expect(fetchDigest).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Start working' })).getByRole('button', {
        name: /^Job Digest/,
      }),
    );
    expect(await screen.findByRole('article', { name: 'Simulation Intern' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '1', code: 'Digit1', altKey: true });
    expect(await screen.findByTestId('main-menu-home')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '6', code: 'Digit6', altKey: true });
    await waitFor(() => expect(screen.getByRole('main', { name: 'Job Digest' })).toHaveFocus());
    expect(document.title).toBe('Job Digest · Career Architect');
  });

  it('says why it could not be loaded, and tries again', async () => {
    const { fetchDigest } = renderApp('home');
    fetchDigest.mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503));
    press('Job Digest');
    expect(screen.getByText('Loading your Job Digest...')).toBeInTheDocument();
    expect(await screen.findByText('The database cannot be reached.')).toBeInTheDocument();
    press('Try Again');
    expect(await screen.findByRole('article', { name: 'Simulation Intern' })).toBeInTheDocument();
    expect(screen.queryByText('The database cannot be reached.')).not.toBeInTheDocument();
  });

  it('goes on looking for jobs in another view', async () => {
    const { api } = renderApp('digest');
    let say: (event: LookEvent) => void = vi.fn();
    let end: () => void = vi.fn();
    vi.spyOn(api, 'streamJobLook').mockImplementation(
      (_goesOn, onEvent) =>
        new Promise((resolve) => {
          say = onEvent;
          end = resolve;
        }),
    );
    await screen.findByRole('article', { name: 'Simulation Intern' });
    press('Look for Jobs');
    press('Applications');
    act(() => say(makeProgress({ done: 3 })));
    press('Job Digest');
    expect(await screen.findByText('3 of 4 lists read')).toBeInTheDocument();
    press('Applications');
    await act(async () => {
      say({
        event: 'done',
        data: { digest: makeDigest({ jobs: [makeFoundJob({ title: 'Compiler Intern' })] }) },
      });
      end();
    });
    vi.spyOn(api, 'fetchDigest').mockReturnValue(new Promise(() => undefined));
    press('Job Digest');
    expect(await screen.findByRole('article', { name: 'Compiler Intern' })).toBeInTheDocument();
  });

  it('describes a job in the Studio to write a resume for it', async () => {
    const { api } = renderApp('digest');
    const { posting } = makeApplication();
    vi.spyOn(api, 'addFoundJobToApplications').mockResolvedValue(
      makeApplication({ posting: { ...posting, title: 'Simulation Intern', company: 'Acme' } }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    press('Write a Resume');
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>(/Job Title/).value).toBe('Simulation Intern'),
    );
    expect(api.fetchApplications).toHaveBeenCalledTimes(1);
  });
});
