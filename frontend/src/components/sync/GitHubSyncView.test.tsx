import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../../api/client';
import type { GitHubRepository } from '../../api/githubTypes';
import { EXPORT_PROFILE } from '../../test/exportProfile';
import { README_MARKER_END, README_MARKER_START } from '../../utils/githubReadme';
import { GitHubSyncView } from './GitHubSyncView';

function repo(name: string, overrides: Partial<GitHubRepository> = {}): GitHubRepository {
  return {
    name,
    full_name: `ada/${name}`,
    description: '',
    html_url: `https://github.com/ada/${name}`,
    homepage: '',
    language: '',
    topics: [],
    stars: 0,
    fork: false,
    archived: false,
    created_at: '',
    pushed_at: '',
    project_id: null,
    project_label: '',
    ...overrides,
  };
}

const REPOS = [
  repo('engine', { project_id: 'p1', project_label: 'Engine (v2)', description: 'Old text' }),
  repo('notes', { project_id: 'p2', project_label: 'Notes' }),
  repo('synced', { project_id: 'missing' }),
  repo('loose'),
  repo('fork', { fork: true }),
];

function mockApi(overrides: Partial<Record<keyof StudioApiClient, unknown>> = {}) {
  const base = {
    fetchGitHubStatus: vi
      .fn()
      .mockResolvedValue({ username: 'ada', username_source: 'profile', can_publish: true }),
    fetchGitHubProfileReadme: vi.fn().mockResolvedValue({
      username: 'ada',
      repository: 'ada/ada',
      exists: true,
      content: `Intro\n${README_MARKER_START}\nold\n${README_MARKER_END}\nOutro\n`,
    }),
    fetchGitHubRepositories: vi.fn().mockResolvedValue({ username: 'ada', repositories: REPOS }),
    publishGitHubProfileReadme: vi
      .fn()
      .mockResolvedValue({ html_url: 'https://github.com/ada/ada/blob/main/README.md', created: false }),
    updateGitHubRepositoryDescription: vi.fn((_owner: string, name: string, description: string) =>
      Promise.resolve(repo(name, { description, project_id: 'p1' })),
    ),
  };
  return { ...base, ...overrides } as typeof base;
}

function renderView(api: ReturnType<typeof mockApi>) {
  return render(
    <GitHubSyncView api={api as unknown as StudioApiClient} profile={EXPORT_PROFILE} />,
  );
}

const readmeBox = () => screen.getByRole('textbox', { name: 'README to publish' }) as HTMLTextAreaElement;

describe('GitHubSyncView', () => {
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('previews the README with only the marked block replaced and publishes it after confirming', async () => {
    const api = mockApi();
    renderView(api);
    expect(screen.getByText('Checking your GitHub account…')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Only the Career Architect section of your README changes; the rest is kept.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Account: ada/)).toBeInTheDocument();
    expect(readmeBox().value.startsWith(`Intro\n${README_MARKER_START}\n\n<div align="center">\n  <h1>Hi there, I'm Ada Lovelace`)).toBe(true);
    expect(readmeBox().value.endsWith(`${README_MARKER_END}\nOutro\n`)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Current on GitHub' }));
    expect(screen.getByLabelText('Current README on GitHub')).toHaveTextContent('old');
    fireEvent.click(screen.getByRole('button', { name: 'README to publish' }));

    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Publish README.md to ada/ada?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Published your profile README.');
    expect(screen.getByRole('link', { name: 'View on GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/ada/ada/blob/main/README.md',
    );
    const published = api.publishGitHubProfileReadme.mock.calls[0][0] as string;
    expect(published).toContain('## 🚀 Featured Projects');
    // The published README is now the current one.
    expect(screen.getByText('Your profile README on GitHub already matches.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish to GitHub' })).toBeDisabled();
  });

  it('regenerates for the chosen language and sections, and keeps or discards manual edits', async () => {
    renderView(mockApi());
    await screen.findByText(/Only the Career Architect section/);
    fireEvent.click(screen.getByRole('button', { name: 'Technical Arsenal' }));
    expect(screen.getByRole('button', { name: 'Technical Arsenal' })).toHaveAttribute('aria-pressed', 'false');
    expect(readmeBox().value).not.toContain('## 🛠️ Technical Arsenal');
    fireEvent.click(screen.getByRole('button', { name: 'Technical Arsenal' }));
    expect(readmeBox().value).toContain('## 🛠️ Technical Arsenal');

    fireEvent.click(screen.getByRole('button', { name: 'fr' }));
    expect(readmeBox().value).toContain('## 🚀 Projets phares');

    fireEvent.change(readmeBox(), { target: { value: 'My own README' } });
    expect(readmeBox().value).toBe('My own README');
    fireEvent.click(screen.getByRole('button', { name: 'Discard my edits' }));
    expect(readmeBox().value).toContain('## 🚀 Projets phares');
    expect(screen.queryByRole('button', { name: 'Discard my edits' })).not.toBeInTheDocument();
  });

  it('lets the user pick the projects to feature', async () => {
    renderView(mockApi());
    await screen.findByText(/Only the Career Architect section/);
    const picker = screen.getByRole('group', { name: 'Projects to feature', hidden: true });
    const engine = within(picker).getByRole('button', { name: 'Engine (v2)', hidden: true });
    expect(engine).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Projects to feature (2 of 2)')).toBeInTheDocument();
    fireEvent.change(readmeBox(), { target: { value: 'My own README' } });
    fireEvent.click(engine);
    expect(readmeBox().value).not.toContain('**Engine**');
    expect(readmeBox().value).toContain('| **Notes** |');
    expect(screen.getByText('Projects to feature (1 of 2)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Featured Projects' }));
    expect(screen.queryByRole('group', { name: 'Projects to feature', hidden: true })).not.toBeInTheDocument();
  });

  it('warns before replacing a README without markers and explains a new one', async () => {
    const api = mockApi({
      fetchGitHubProfileReadme: vi
        .fn()
        .mockResolvedValue({ username: 'ada', repository: 'ada/ada', exists: true, content: '# Mine' }),
    });
    renderView(api);
    expect(
      await screen.findByText(/was not made with Career Architect, so publishing replaces all of it/),
    ).toBeInTheDocument();
  });

  it('creates the README when there is none yet', async () => {
    const api = mockApi({
      fetchGitHubProfileReadme: vi
        .fn()
        .mockResolvedValue({ username: 'ada', repository: 'ada/ada', exists: false, content: '' }),
      publishGitHubProfileReadme: vi.fn().mockResolvedValue({ html_url: '', created: true }),
    });
    renderView(api);
    expect(await screen.findByText('Publishing creates README.md in ada/ada.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Current on GitHub' }));
    expect(screen.getByText('There is no profile README yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Created your profile README.');
    expect(screen.queryByRole('link', { name: 'View on GitHub' })).not.toBeInTheDocument();
  });

  it('copies the Markdown and reports clipboard failures', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderView(mockApi());
    await screen.findByText(/Only the Career Architect section/);
    fireEvent.click(screen.getByRole('button', { name: 'Copy Markdown' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(readmeBox().value);
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.getByRole('button', { name: 'Copy Markdown' })).toBeInTheDocument();

    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy Markdown' }));
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy failed' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copied' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(4));
  });

  it('proposes repository descriptions from the linked projects and updates them after confirming', async () => {
    const api = mockApi();
    renderView(api);
    const engine = (await screen.findByText('engine')).closest('li') as HTMLElement;
    expect(within(engine).getByText('Old text')).toBeInTheDocument();
    expect(within(engine).getByText('Computes Bernoulli numbers.')).toBeInTheDocument();
    const notes = screen.getByText('notes').closest('li') as HTMLElement;
    expect(within(notes).getByText('(none)')).toBeInTheDocument();
    expect(within(notes).getByText('(no brief description)')).toBeInTheDocument();
    expect(within(notes).getByRole('button', { name: 'Update on GitHub' })).toBeDisabled();
    expect(screen.queryByText('synced')).not.toBeInTheDocument();
    expect(screen.getByText(/1 repository is not linked to a project yet/)).toBeInTheDocument();

    fireEvent.click(within(engine).getByRole('button', { name: 'Update on GitHub' }));
    const dialog = screen.getByRole('alertdialog', {
      name: 'Update the description of ada/engine?',
    });
    expect(dialog).toHaveTextContent('GitHub will show: “Computes Bernoulli numbers.”');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Updated the description of engine.',
    );
    expect(api.updateGitHubRepositoryDescription).toHaveBeenCalledWith(
      'ada',
      'engine',
      'Computes Bernoulli numbers.',
    );
    expect(within(engine).getByText('Up to date')).toBeInTheDocument();
  });

  it('cancels a confirmation with Cancel or Escape', async () => {
    const api = mockApi();
    renderView(api);
    await screen.findByText(/Only the Career Architect section/);
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    fireEvent.keyDown(window, { key: 'Tab' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(api.publishGitHubProfileReadme).not.toHaveBeenCalled();
  });

  it('shows GitHub errors from publishing and updating', async () => {
    const api = mockApi({
      publishGitHubProfileReadme: vi.fn().mockRejectedValue(new Error('Create the repository first.')),
      updateGitHubRepositoryDescription: vi.fn().mockRejectedValue('nope'),
    });
    renderView(api);
    await screen.findByText(/Only the Career Architect section/);
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Create the repository first.');

    const engine = screen.getByText('engine').closest('li') as HTMLElement;
    fireEvent.click(within(engine).getByRole('button', { name: 'Update on GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('GitHub refused the change.')).toBeInTheDocument();
  });

  it('explains a missing token and disables publishing', async () => {
    renderView(
      mockApi({
        fetchGitHubStatus: vi
          .fn()
          .mockResolvedValue({ username: 'grace', username_source: 'settings', can_publish: false }),
        fetchGitHubRepositories: vi.fn().mockResolvedValue({ username: 'grace', repositories: [repo('loose')] }),
      }),
    );
    expect(
      await screen.findByText(/Account: grace · Your account is not connected for publishing/),
    ).toBeInTheDocument();
    await screen.findByText(/Only the Career Architect section/);
    expect(screen.getByRole('button', { name: 'Publish to GitHub' })).toBeDisabled();
    expect(screen.getByText('No project links to one of your repositories yet.')).toBeInTheDocument();
  });

  it('asks for a GitHub account when none is set', async () => {
    const api = mockApi({
      fetchGitHubStatus: vi
        .fn()
        .mockResolvedValue({ username: '', username_source: '', can_publish: false }),
    });
    renderView(api);
    expect(await screen.findByText(/No GitHub account is set/)).toBeInTheDocument();
    expect(api.fetchGitHubProfileReadme).not.toHaveBeenCalled();
    expect(screen.queryByText('Profile README')).not.toBeInTheDocument();
  });

  it('shows loading states and load errors', async () => {
    let finishRepos: (value: unknown) => void = () => {};
    renderView(
      mockApi({
        fetchGitHubProfileReadme: vi.fn(() => new Promise(() => {})),
        fetchGitHubRepositories: vi.fn(
          () =>
            new Promise((resolve) => {
              finishRepos = resolve;
            }),
        ),
      }),
    );
    expect(await screen.findByText('Loading your current README…')).toBeInTheDocument();
    expect(screen.getByText('Loading repositories…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Markdown' })).toBeDisabled();
    expect(readmeBox().value).toBe('');
    finishRepos({ username: 'ada', repositories: [] });
  });

  it('reports a failed account check and ignores late failures after closing', async () => {
    renderView(mockApi({ fetchGitHubStatus: vi.fn().mockRejectedValue('offline') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach GitHub.');

    let fail: (reason: unknown) => void = () => {};
    const { unmount } = renderView(
      mockApi({
        fetchGitHubStatus: vi.fn(
          () =>
            new Promise((_resolve, reject) => {
              fail = reject;
            }),
        ),
      }),
    );
    unmount();
    await act(async () => fail(new Error('late')));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
