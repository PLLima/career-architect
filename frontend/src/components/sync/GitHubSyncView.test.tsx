import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../../api/client';
import type {
  GitHubRepository,
  RepositoryPatch,
  RepositorySuggestion,
} from '../../api/githubTypes';
import { accessibilityProblems } from '../../test/axe';
import { EXPORT_PROFILE } from '../../test/exportProfile';
import { README_MARKER_END, README_MARKER_START } from '../../utils/githubReadme';
import { loadReadmeDraft } from '../../utils/readmeDraft';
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

function suggestion(overrides: Partial<RepositorySuggestion> = {}): RepositorySuggestion {
  return {
    name: '',
    description: '',
    homepage: '',
    topics: [],
    reasons: {},
    warnings: [],
    has_releases: false,
    has_deployments: false,
    model_used: 'model',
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
    suggestGitHubRepository: vi.fn((_owner: string, name: string) =>
      Promise.resolve(suggestion({ description: `A better ${name}.`, topics: ['game'] })),
    ),
    updateGitHubRepository: vi.fn((_owner: string, name: string, patch: RepositoryPatch) =>
      Promise.resolve({
        repository: repo(patch.name ?? name, {
          project_id: 'p1',
          project_label: 'Engine (v2)',
          ...patch,
          full_name: `ada/${patch.name ?? name}`,
        }),
        project_relinked: patch.name !== undefined,
      }),
    ),
  };
  return { ...base, ...overrides } as typeof base;
}

function renderView(
  api: ReturnType<typeof mockApi>,
  props: Partial<ComponentProps<typeof GitHubSyncView>> = {},
) {
  return render(
    <GitHubSyncView
      api={api as unknown as StudioApiClient}
      profile={EXPORT_PROFILE}
      {...props}
    />,
  );
}

/** Opens one repository and returns its card. */
async function openCard(name: RegExp): Promise<HTMLElement> {
  const toggle = await screen.findByRole('button', { name, expanded: false });
  fireEvent.click(toggle);
  return toggle.closest('li') as HTMLElement;
}

const readmeBox = () => screen.getByRole('textbox', { name: 'README to publish' }) as HTMLTextAreaElement;

describe('GitHubSyncView', () => {
  const writeText = vi.fn();

  beforeEach(() => {
    window.sessionStorage.clear();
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

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = screen.getByRole('region', { name: 'Preview of the README to publish' });
    expect(within(preview).getByRole('heading', { level: 1 })).toHaveTextContent(
      "Hi there, I'm Ada Lovelace",
    );
    // Badges stay text until loaded, so no other site sees the preview.
    expect(preview.querySelector('img')).toBeNull();
    expect(screen.getByText(/Badges show as text: loading them lets img\.shields\.io see your address\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load badges' }));
    expect(screen.getByRole('button', { name: 'Load badges' })).toHaveAttribute('aria-pressed', 'true');
    const badges = [
      ...screen
        .getByRole('region', { name: 'Preview of the README to publish' })
        .querySelectorAll('img'),
    ];
    expect(badges.length).toBeGreaterThan(0);
    for (const badge of badges) {
      expect(new URL(badge.getAttribute('src') ?? '').hostname).toBe('img.shields.io');
      expect(badge).toHaveAttribute('referrerpolicy', 'no-referrer');
    }
    // Heading levels too: the README goes from its title to its sections without a gap.
    expect(await accessibilityProblems(screen.getByRole('tabpanel'))).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));

    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Publish README.md to ada/ada?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/Published your profile README\./)).toBeInTheDocument();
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

  it('shows the suggested and the current README, alone or side by side, as Markdown or rendered', async () => {
    const badge = '![Build status](https://img.shields.io/badge/Build-Passing-blue)';
    const api = mockApi({
      fetchGitHubProfileReadme: vi.fn().mockResolvedValue({
        username: 'ada',
        repository: 'ada/ada',
        exists: true,
        content: `# Mine\n\n${README_MARKER_START}\nold ${badge}\n${README_MARKER_END}\n`,
      }),
    });
    renderView(api);
    await screen.findByText(/Only the Career Architect section/);
    const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
    const showAs = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const currentMarkdown = () => screen.queryByRole('region', { name: 'Current README on GitHub' });
    const currentPreview = () =>
      screen.queryByRole('region', { name: 'Preview of the current README on GitHub' });
    const suggestedPreview = () =>
      screen.queryByRole('region', { name: 'Preview of the README to publish' });
    expect(currentMarkdown()).not.toBeInTheDocument();

    // Both Markdown texts, the suggested one still editable.
    tab('Side by side');
    expect(currentMarkdown()).toHaveTextContent('# Mine');
    expect(readmeBox().value).toContain("Hi there, I'm Ada Lovelace");
    fireEvent.change(readmeBox(), { target: { value: '# Edited' } });
    expect(await accessibilityProblems(screen.getByRole('tabpanel'))).toEqual([]);

    // Both previews, with one switch for the badges of both.
    showAs('Preview');
    expect(within(currentPreview()!).getByRole('heading', { level: 1 })).toHaveTextContent('Mine');
    expect(within(suggestedPreview()!).getByRole('heading', { level: 1 })).toHaveTextContent('Edited');
    expect(currentPreview()!.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load badges' }));
    expect(currentPreview()!.querySelector('img')).toHaveAttribute('alt', 'Build status');
    expect(await accessibilityProblems(screen.getByRole('tabpanel'))).toEqual([]);

    // Scrolling one scrolls the other.
    for (const [pane, scrollHeight] of [
      [currentPreview()!, 700],
      [suggestedPreview()!, 1300],
    ] as const) {
      Object.defineProperty(pane, 'scrollHeight', { value: scrollHeight });
      Object.defineProperty(pane, 'clientHeight', { value: 100 });
    }
    currentPreview()!.scrollTop = 300;
    fireEvent.scroll(currentPreview()!);
    expect(suggestedPreview()!.scrollTop).toBe(600);

    // One at a time, keeping the chosen format.
    tab('Current on GitHub');
    expect(currentPreview()).toBeInTheDocument();
    expect(suggestedPreview()).not.toBeInTheDocument();
    showAs('Markdown');
    expect(currentMarkdown()).toHaveTextContent(badge);
    tab('Suggested');
    expect(readmeBox().value).toBe('# Edited');
    expect(currentMarkdown()).not.toBeInTheDocument();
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
    fireEvent.click(engine);
    expect(readmeBox().value).not.toContain('**Engine**');
    expect(readmeBox().value).toContain('| **Notes** |');
    expect(screen.getByText('Projects to feature (1 of 2)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Featured Projects' }));
    expect(screen.queryByRole('group', { name: 'Projects to feature', hidden: true })).not.toBeInTheDocument();
  });

  it('asks before a choice drops what was edited by hand', async () => {
    renderView(mockApi());
    await screen.findByText(/Only the Career Architect section/);
    fireEvent.change(readmeBox(), { target: { value: 'My own README' } });
    const choice = screen.getByRole('button', { name: 'Featured Projects' });
    fireEvent.click(choice);
    const ask = () => within(screen.getByRole('alertdialog', { name: 'Discard your edits?' }));
    fireEvent.click(ask().getByRole('button', { name: 'Cancel' }));
    expect(readmeBox().value).toBe('My own README');
    expect(choice).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(choice);
    fireEvent.click(ask().getByRole('button', { name: 'Discard' }));
    expect(choice).toHaveAttribute('aria-pressed', 'false');
    expect(readmeBox().value).not.toContain('**Engine**');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('keeps the edited README, in its language, until it is published', async () => {
    const api = mockApi();
    const first = renderView(api);
    await screen.findByText(/Only the Career Architect section/);
    const language = () => screen.getByRole('group', { name: 'Language of the profile README' });
    fireEvent.click(within(language()).getByRole('button', { name: 'fr' }));
    fireEvent.change(readmeBox(), { target: { value: 'Mon README' } });
    expect(screen.getByText(/This text has your own edits/)).toBeInTheDocument();
    first.unmount();

    vi.mocked(api.fetchGitHubProfileReadme).mockResolvedValue({
      username: 'ada',
      repository: 'ada/ada',
      exists: true,
      content: 'Something else',
    });
    const second = renderView(api);
    await screen.findByText(/This text has your own edits/);
    expect(readmeBox().value).toBe('Mon README');
    expect(within(language()).getByRole('button', { name: 'fr' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    second.unmount();

    // Once GitHub has it, nothing is left to keep.
    vi.mocked(api.fetchGitHubProfileReadme).mockResolvedValue({
      username: 'ada',
      repository: 'ada/ada',
      exists: true,
      content: 'Mon README',
    });
    renderView(api);
    await screen.findByText(/already matches/);
    expect(screen.queryByText(/This text has your own edits/)).not.toBeInTheDocument();
    expect(loadReadmeDraft()).toBeNull();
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
    fireEvent.click(screen.getByRole('tab', { name: 'Side by side' }));
    expect(screen.getByText('There is no profile README yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText('There is no profile README yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/Created your profile README\./)).toBeInTheDocument();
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

  it('suggests details on request and applies only what the user picked and confirmed', async () => {
    const api = mockApi({
      suggestGitHubRepository: vi.fn().mockResolvedValue(
        suggestion({
          name: 'difference-engine',
          description: 'A mechanical calculator (Python).',
          homepage: 'https://engine.example',
          topics: ['math', 'computing'],
          reasons: { description: 'Says what it is.' },
          warnings: ['Check the number 8: the repository does not mention it.'],
          has_releases: true,
        }),
      ),
    });
    renderView(api, { provider: 'gemini', geminiTier: 'free' });
    const card = await openCard(/^engine/);
    expect(within(card).getByText('Nothing picked to update.')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Suggest improvements' }));
    expect(await within(card).findByText('4 suggestions')).toBeInTheDocument();
    expect(api.suggestGitHubRepository).toHaveBeenCalledWith(
      'ada',
      'engine',
      { provider: 'gemini', gemini_tier: 'free' },
      expect.any(AbortSignal),
    );
    expect(within(card).getByText('Says what it is.')).toBeInTheDocument();
    expect(within(card).getByText(/Check the number 8/)).toBeInTheDocument();
    expect(within(card).getByText('Show: it has releases.')).toBeInTheDocument();
    expect(within(card).getByText('Hide: it has none yet.')).toBeInTheDocument();

    // A new name changes the address, so it is offered but not picked.
    expect(within(card).getByRole('checkbox', { name: 'Apply the new name' })).not.toBeChecked();
    expect(within(card).getByText('To update: description, topics, website')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Apply the new website' }));
    fireEvent.click(within(card).getByRole('button', { name: 'math' }));
    expect(within(card).getByRole('button', { name: 'math' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    fireEvent.click(within(card).getByRole('button', { name: 'Update on GitHub' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Update ada/engine on GitHub?' });
    expect(dialog).toHaveTextContent('New descriptionA mechanical calculator (Python).');
    expect(dialog).toHaveTextContent('New topicscomputing');
    expect(dialog).not.toHaveTextContent('New website');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));
    expect(await screen.findByText(/Updated engine on GitHub\./)).toBeInTheDocument();
    expect(api.updateGitHubRepository).toHaveBeenCalledWith('ada', 'engine', {
      description: 'A mechanical calculator (Python).',
      topics: ['computing'],
    });
    // What was not applied stays on offer.
    expect(within(card).getByText('2 suggestions')).toBeInTheDocument();
  });

  it('renames a repository, follows it, and reloads the relinked project', async () => {
    const api = mockApi();
    const onProfileChanged = vi.fn();
    renderView(api, { onProfileChanged });
    const card = await openCard(/^engine/);
    const name = within(card).getByRole('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'two words' } });
    expect(within(card).getByRole('alert')).toHaveTextContent('A name can only hold letters');
    expect(within(card).getByRole('button', { name: 'Update on GitHub' })).toBeDisabled();
    fireEvent.change(name, { target: { value: 'difference-engine' } });
    expect(within(card).getByText(/GitHub redirects the old one/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Update on GitHub' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('The link of your project “Engine (v2)” will follow');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));
    expect(
      await screen.findByRole('button', { name: /^difference-engine/, expanded: true }),
    ).toBeInTheDocument();
    expect(onProfileChanged).toHaveBeenCalledTimes(1);
  });

  it('lets the user write details without a suggestion, within GitHub’s limits', async () => {
    renderView(mockApi());
    const card = await openCard(/^notes/);
    const description = within(card).getByRole('textbox', { name: 'Description' });
    fireEvent.change(description, { target: { value: 'd'.repeat(351) } });
    expect(within(card).getByText('351 / 350')).toBeInTheDocument();
    expect(within(card).getByRole('alert')).toHaveTextContent('longer than 350 characters');
    fireEvent.change(description, { target: { value: 'My notes' } });
    fireEvent.change(within(card).getByRole('textbox', { name: 'Website' }), {
      target: { value: 'my notes' },
    });
    expect(within(card).getByRole('alert')).toHaveTextContent('Enter a complete web address');
    fireEvent.change(within(card).getByRole('textbox', { name: 'Website' }), {
      target: { value: 'https://notes.example' },
    });
    expect(within(card).getByText('To update: description, website')).toBeInTheDocument();
    expect(within(card).getByText('No topics yet.')).toBeInTheDocument();
    // Pressing the header again closes the card.
    fireEvent.click(within(card).getByRole('button', { name: /^notes/ }));
    expect(within(card).getByRole('button', { name: /^notes/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('suggests for the whole page, can be stopped, and keeps the results', async () => {
    let release: (value: RepositorySuggestion) => void = () => {};
    const suggest = vi
      .fn()
      .mockResolvedValueOnce(suggestion({ description: 'First.' }))
      .mockImplementation(
        (_owner: string, _name: string, _model: unknown, signal: AbortSignal) =>
          new Promise((resolve, reject) => {
            release = resolve;
            signal.addEventListener('abort', () => reject(new Error('stopped')));
          }),
      );
    const { unmount } = renderView(mockApi({ suggestGitHubRepository: suggest }));
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest for these 5' }));
    expect(await screen.findByText(/Writing suggestions \(2 of 5\)/)).toBeInTheDocument();
    expect(screen.getByLabelText('Writing suggestions')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByRole('button', { name: 'Suggest for these 4' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    release(suggestion());
    unmount();

    renderView(mockApi());
    expect(await screen.findByText('1 suggestion')).toBeInTheDocument();
  });

  it('searches and filters the repositories', async () => {
    renderView(mockApi());
    const search = await screen.findByRole('searchbox');
    fireEvent.change(search, { target: { value: 'loose' } });
    expect(screen.getByRole('button', { name: /^loose/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^engine/ })).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'nothing like this' } });
    expect(screen.getByText('No repository matches your search.')).toBeInTheDocument();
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
      updateGitHubRepository: vi.fn().mockRejectedValue('nope'),
      suggestGitHubRepository: vi.fn().mockRejectedValue(new Error('out of tokens')),
    });
    renderView(api);
    await screen.findByText(/Only the Career Architect section/);
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Create the repository first.');

    const card = await openCard(/^engine/);
    fireEvent.click(within(card).getByRole('button', { name: 'Suggest improvements' }));
    expect(await screen.findByText(/out of tokens/)).toBeInTheDocument();
    fireEvent.change(within(card).getByRole('textbox', { name: 'Description' }), {
      target: { value: 'New' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Update on GitHub' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('GitHub refused the change.')).toBeInTheDocument();
  });

  it('explains a missing token and disables publishing', async () => {
    renderView(
      mockApi({
        fetchGitHubStatus: vi
          .fn()
          .mockResolvedValue({ username: 'grace', username_source: 'settings', can_publish: false }),
        fetchGitHubRepositories: vi.fn().mockResolvedValue({ username: 'grace', repositories: [] }),
      }),
    );
    expect(
      await screen.findByText(/Account: grace · Your account is not connected for publishing/),
    ).toBeInTheDocument();
    await screen.findByText(/Only the Career Architect section/);
    expect(screen.getByRole('button', { name: 'Publish to GitHub' })).toBeDisabled();
    expect(screen.getByText('You have no public repositories yet.')).toBeInTheDocument();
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
