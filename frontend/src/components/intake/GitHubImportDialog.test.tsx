import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../../api/client';
import type { GitHubRepository } from '../../api/githubTypes';
import { GitHubImportDialog } from './GitHubImportDialog';

function repo(name: string, overrides: Partial<GitHubRepository> = {}): GitHubRepository {
  return {
    name,
    full_name: `ada/${name}`,
    description: `${name} description`,
    html_url: `https://github.com/ada/${name}`,
    homepage: '',
    language: 'Python',
    topics: [],
    stars: 0,
    fork: false,
    archived: false,
    created_at: '2025-01-01T00:00:00Z',
    pushed_at: '2026-12-01T00:00:00Z',
    project_id: null,
    project_label: '',
    ...overrides,
  };
}

const REPOS = [
  repo('orderbook', { stars: 12, topics: ['quant'], language: 'C++' }),
  repo('career-architect', { project_id: 'p1', project_label: 'Career Architect' }),
  repo('dotfiles', { fork: true, archived: true, language: '' }),
];

function renderDialog(
  api: Partial<Record<keyof StudioApiClient, unknown>>,
  slots = 5,
  linked?: string,
) {
  const onAttach = vi.fn();
  const onClose = vi.fn();
  render(
    <GitHubImportDialog
      api={api as unknown as StudioApiClient}
      slots={slots}
      linked={linked}
      onAttach={onAttach}
      onClose={onClose}
    />,
  );
  return { onAttach, onClose };
}

const listApi = (repositories = REPOS) => ({
  fetchGitHubRepositories: vi.fn().mockResolvedValue({ username: 'ada', repositories }),
  fetchGitHubRepositoryBrief: vi.fn((owner: string, name: string) =>
    Promise.resolve({ filename: `github-${name}.md`, markdown: `# ${owner}/${name}` }),
  ),
});

describe('GitHubImportDialog', () => {
  it('lists repositories, hides forks until asked, filters and marks stored projects', async () => {
    renderDialog(listApi());
    expect(screen.getByText('Loading repositories…')).toBeInTheDocument();
    expect(await screen.findByText('orderbook')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Import from GitHub · ada' })).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('In Career Database · Career Architect')).toBeInTheDocument();
    expect(screen.queryByText('dotfiles')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Show forks (1)'));
    expect(screen.getByText('dotfiles')).toBeInTheDocument();
    expect(screen.getByText('Fork')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();

    const search = screen.getByRole('searchbox', { name: 'Search repositories' });
    fireEvent.change(search, { target: { value: 'QUANT' } });
    expect(screen.getByText('orderbook')).toBeInTheDocument();
    expect(screen.queryByText('career-architect')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'nothing-like-this' } });
    expect(screen.getByText('No repository matches the search.')).toBeInTheDocument();
  });

  it('attaches the selected repositories as Markdown files', async () => {
    const api = listApi();
    const { onAttach, onClose } = renderDialog(api);
    fireEvent.click(await screen.findByRole('checkbox', { name: /orderbook/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /career-architect/ }));
    expect(screen.getByText('2 of up to 5 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /career-architect/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /career-architect/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Attach 2 repositories' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.fetchGitHubRepositoryBrief).toHaveBeenCalledWith('ada', 'orderbook');
    const files = onAttach.mock.calls[0][0] as File[];
    expect(files.map((file) => [file.name, file.type])).toEqual([
      ['github-orderbook.md', 'text/markdown'],
      ['github-career-architect.md', 'text/markdown'],
    ]);
  });

  it('keeps failed repositories selected with their error', async () => {
    const api = listApi();
    api.fetchGitHubRepositoryBrief.mockImplementation((_owner: string, name: string) =>
      name === 'orderbook'
        ? Promise.reject(new Error('GitHub could not find it.'))
        : Promise.resolve({ filename: `github-${name}.md`, markdown: '#' }),
    );
    const { onAttach, onClose } = renderDialog(api);
    fireEvent.click(await screen.findByRole('checkbox', { name: /orderbook/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /career-architect/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach 2 repositories' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ada/orderbook: GitHub could not find it.',
    );
    expect(onClose).not.toHaveBeenCalled();
    expect((onAttach.mock.calls[0][0] as File[]).map((file) => file.name)).toEqual([
      'github-career-architect.md',
    ]);
    expect(screen.getByRole('checkbox', { name: /orderbook/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /career-architect/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Attach repository' })).toBeEnabled();
  });

  it('reports a generic error when a brief fails without a message', async () => {
    const api = listApi();
    api.fetchGitHubRepositoryBrief.mockRejectedValue('boom');
    const { onAttach } = renderDialog(api);
    fireEvent.click(await screen.findByRole('checkbox', { name: /orderbook/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach repository' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ada/orderbook: could not be read');
    expect(onAttach).not.toHaveBeenCalled();
  });

  it('limits the selection to the free document slots', async () => {
    renderDialog(listApi(), 1);
    fireEvent.click(await screen.findByRole('checkbox', { name: /orderbook/ }));
    expect(screen.getByRole('checkbox', { name: /career-architect/ })).toBeDisabled();
    expect(screen.getByText('1 of up to 1 selected')).toBeInTheDocument();
  });

  it('starts with the repository of a link, also one of somebody else or a hidden fork', async () => {
    const api = listApi();
    const { onAttach } = renderDialog(api, 5, 'Ada/DotFiles');
    const boxes = await screen.findAllByRole('checkbox', { name: /description|From the link/ });
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toBe(screen.getByRole('checkbox', { name: /^dotfiles/ }));
    expect(boxes[0]).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Attach repository' }));
    await waitFor(() => expect(onAttach).toHaveBeenCalled());
    expect(api.fetchGitHubRepositoryBrief).toHaveBeenCalledWith('ada', 'dotfiles');
  });

  it('can attach the repository of a link that is not in the list, or without a list', async () => {
    const api = listApi();
    renderDialog(api, 5, 'grace/engine');
    const own = await screen.findByRole('checkbox', { name: /orderbook/ });
    const box = screen.getByRole('checkbox', { name: /^grace\/engine From the link in your notes/ });
    expect(box).toBeChecked();
    expect(own).not.toBeChecked();
    cleanup();

    const failing = {
      ...listApi(),
      fetchGitHubRepositories: vi.fn().mockRejectedValue(new Error('No account.')),
    };
    const { onClose } = renderDialog(failing, 5, 'grace/engine');
    expect(await screen.findByRole('alert')).toHaveTextContent('No account.');
    expect(screen.getByRole('checkbox', { name: /^grace\/engine/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Attach repository' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(failing.fetchGitHubRepositoryBrief).toHaveBeenCalledWith('grace', 'engine');
    cleanup();

    renderDialog(listApi(), 0, 'grace/engine');
    expect(await screen.findByRole('checkbox', { name: /^grace\/engine/ })).not.toBeChecked();
  });

  it('explains when no document slot is free', async () => {
    renderDialog(listApi(), 0);
    expect(
      await screen.findByText('Remove a document from your notes to attach repositories.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /orderbook/ })).toBeDisabled();
  });

  it('shows load errors and empty accounts', async () => {
    renderDialog({
      fetchGitHubRepositories: vi.fn().mockRejectedValue(new Error('No GitHub account is set.')),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('No GitHub account is set.');
  });

  it('falls back to a generic load error and handles accounts without repositories', async () => {
    renderDialog({ fetchGitHubRepositories: vi.fn().mockRejectedValue('x') });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load your GitHub repositories.',
    );
  });

  it('says when the account has no public repositories', async () => {
    renderDialog(listApi([]));
    expect(
      await screen.findByText('This account has no public repositories.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('closes with Escape or Cancel, but not while attaching', async () => {
    const api = listApi();
    let resolveBrief: (value: { filename: string; markdown: string }) => void = () => {};
    api.fetchGitHubRepositoryBrief.mockReturnValue(
      new Promise((resolve) => {
        resolveBrief = resolve;
      }),
    );
    const { onClose } = renderDialog(api);
    fireEvent.click(await screen.findByRole('checkbox', { name: /orderbook/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Attach repository' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await act(async () => resolveBrief({ filename: 'github-orderbook.md', markdown: '#' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('ignores a load that fails after the dialog closed', async () => {
    let rejectLoad: (reason: unknown) => void = () => {};
    const fetchGitHubRepositories = vi.fn(
      (signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          rejectLoad = reject;
          expect(signal.aborted).toBe(false);
        }),
    );
    const { unmount } = render(
      <GitHubImportDialog
        api={{ fetchGitHubRepositories } as unknown as StudioApiClient}
        slots={5}
        onAttach={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const signal = (fetchGitHubRepositories.mock.calls[0] as unknown as [AbortSignal])[0];
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => rejectLoad(new DOMException('aborted', 'AbortError')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
