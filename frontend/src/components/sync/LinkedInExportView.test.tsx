import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../../api/client';
import type { LinkedInPostDraft, LinkedInText, LinkedInTextDraft } from '../../api/linkedinTypes';
import type { ProfessionalProfile } from '../../api/profileTypes';
import { EXPORT_PROFILE } from '../../test/exportProfile';
import { accessibilityProblems } from '../../test/axe';
import { chooseOption } from '../../test/selectMenu';
import { snapshotKey } from '../../utils/linkedinSnapshot';
import { LinkedInExportView } from './LinkedInExportView';

const STORAGE_KEY = 'career-architect:linkedin-copied:v1';

const HEADLINE = 'Engineer @ Acme | Algorithms | Compilers';
const INTRO = 'Headline & About: Ada Lovelace';

const projectText = (context: string, actions: string, results: string): LinkedInText => ({
  headline: '',
  intro: '',
  projects: [],
  experience: [],
  tech_stack: [],
  availability: '',
  context,
  actions,
  results,
  description: '',
});

const TEXT_DRAFT: LinkedInTextDraft = {
  languages: {
    en: projectText('A 36h sprint.', 'Built an engine.', 'Won in 99 ways.'),
    fr: projectText('Un sprint de 36 h.', 'Moteur construit.', 'Gagné de 99 façons.'),
    'pt-br': projectText('Um sprint de 36 h.', 'Motor construído.', 'Venceu de 99 formas.'),
  },
  warnings: ['Check the number 99.'],
  model_used: 'some-model',
};

const POST_DRAFT: LinkedInPostDraft = {
  languages: {
    en: {
      hook: '⚡ 36 hours, 1 engine',
      story: 'We built the *Engine*.',
      highlights: [{ emoji: '⚙️', text: 'It runs' }],
      thanks: '',
    },
  },
  hashtags: ['Engine'],
  warnings: ['Check the number 36.'],
  model_used: 'some-model',
};

const block = (name: string) => screen.getByRole('article', { name });

describe('LinkedInExportView', () => {
  const writeText = vi.fn();
  const draftLinkedInText = vi.fn();
  const draftLinkedInPost = vi.fn();
  const api = { draftLinkedInText, draftLinkedInPost } as unknown as StudioApiClient;

  beforeEach(() => {
    draftLinkedInText.mockReset().mockResolvedValue(TEXT_DRAFT);
    draftLinkedInPost.mockReset().mockResolvedValue(POST_DRAFT);
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('lists copy blocks with limits and remembers what was copied', async () => {
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    expect(screen.getByRole('link', { name: /Open my LinkedIn profile/ })).toHaveAttribute(
      'href',
      'https://linkedin.com/in/ada',
    );
    const intro = block(INTRO);
    expect(within(intro).getByText(HEADLINE)).toBeInTheDocument();
    expect(within(intro).getByText('40 / 220')).toBeInTheDocument();
    expect(within(intro).getAllByText('Not copied yet')).toHaveLength(2);
    const pendingBefore = screen.getByText(/fields differ from what you last copied/).textContent;

    fireEvent.click(within(intro).getByRole('button', { name: 'Copy Headline' }));
    expect(await within(intro).findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(HEADLINE);
    expect(within(intro).getAllByText('Not copied yet')).toHaveLength(1);
    expect(screen.getByText(/fields differ/).textContent).not.toBe(pendingBefore);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')).toEqual({
      [snapshotKey('en', 'intro:profile', 'headline')]: HEADLINE,
    });

    // Dates are shown for reference, without a copy button.
    const experience = block('Experience: Engineer');
    expect(within(experience).getByText('Jan 2024 – Present')).toBeInTheDocument();
    expect(within(experience).queryByRole('button', { name: 'Copy Dates' })).not.toBeInTheDocument();
  });

  it('copies texts of several lines with a paragraph per line, so blank lines are kept', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write, writeText },
    });
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly parts: Record<string, Blob>) {}
      },
    );
    try {
      render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
      const intro = within(block(INTRO));
      fireEvent.click(intro.getByRole('button', { name: 'Copy About' }));
      await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
      const { parts } = write.mock.calls[0][0][0] as { parts: Record<string, Blob> };
      const read = (blob: Blob) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsText(blob);
        });
      const html = await read(parts['text/html']);
      const plain = await read(parts['text/plain']);
      expect(html).toContain('<p>First paragraph with impact.</p><p><br></p><p>Second one.</p>');
      expect(plain).toContain('First paragraph with impact.\n\nSecond one.');

      // A single line and the list of skills stay plain.
      fireEvent.click(intro.getByRole('button', { name: 'Copy Headline' }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(HEADLINE));
      fireEvent.click(
        within(block('Skills: 2 skills')).getByRole('button', { name: 'Copy all Skills' }),
      );
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('Python\nLeadership'));
      expect(write).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows what changed since the last copy', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [snapshotKey('en', 'intro:profile', 'headline')]: 'Engineer @ | Algorithms | Compilers' }),
    );
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    const intro = block(INTRO);
    expect(within(intro).getByText('Changed since last copy')).toBeInTheDocument();
    fireEvent.click(within(intro).getByRole('button', { name: 'Show changes' }));
    const diff = within(intro).getByTestId('linkedin-diff');
    expect(diff.querySelector('ins')?.textContent).toBe('Acme ');
    expect(diff.querySelector('del')).toBeNull();
    fireEvent.click(within(intro).getByRole('button', { name: 'Hide changes' }));
    expect(within(intro).queryByTestId('linkedin-diff')).not.toBeInTheDocument();
  });

  it('shows removed words in the diff', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [snapshotKey('en', 'intro:profile', 'headline')]: `Old ${HEADLINE}` }),
    );
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(screen.getByTestId('linkedin-diff').querySelector('del')?.textContent).toBe('Old ');
  });

  it('filters by section and to the blocks that still need copying', () => {
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    const about = within(block(INTRO)).getByText(/First paragraph with impact/).textContent ?? '';
    cleanup();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        [snapshotKey('en', 'intro:profile', 'headline')]: HEADLINE,
        [snapshotKey('en', 'intro:profile', 'about')]: about,
      }),
    );
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    chooseOption(screen.getByRole('combobox', { name: /Copy status/ }), 'To update on LinkedIn');
    expect(screen.queryByRole('article', { name: INTRO })).not.toBeInTheDocument();
    expect(block('Experience: Engineer')).toBeInTheDocument();

    chooseOption(screen.getByRole('combobox', { name: /Copy status/ }), 'Any status');
    chooseOption(screen.getByRole('combobox', { name: /Section/ }), 'Headline & About');
    expect(block(INTRO)).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Experience: Engineer' })).not.toBeInTheDocument();
    expect(screen.getByText(/fields differ/)).toBeInTheDocument();

    chooseOption(screen.getByRole('combobox', { name: /Section/ }), 'All sections');
    expect(block('Languages: English')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'mentor' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing at all' } });
    expect(screen.getByText('No block matches your search and filters.')).toBeInTheDocument();
  });

  it('shows only the filters and sort orders that fit the chosen section', () => {
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    const filter = (name: RegExp) => screen.queryByRole('combobox', { name });
    chooseOption(filter(/Organization/)!, 'Acme');
    chooseOption(filter(/Sort by/)!, 'Organization');
    expect(filter(/Year/)).toBeInTheDocument();

    // Skills are one block: no organization, year or order to choose, and none left active.
    chooseOption(filter(/Section/)!, 'Skills');
    expect(block('Skills: 2 skills')).toBeInTheDocument();
    for (const name of [/Organization/, /Skill/, /Year/, /Sort by/]) {
      expect(filter(name)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /Ascending|Descending/ })).not.toBeInTheDocument();

    chooseOption(filter(/Section/)!, 'Projects');
    expect(filter(/Organization/)).not.toBeInTheDocument();
    expect(filter(/Sort by/)).toHaveTextContent('Current first');
    expect(screen.getAllByRole('article')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(filter(/Organization/)).toBeInTheDocument();
  });

  it('shows skills as pills that copy one by one or all together', async () => {
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    chooseOption(screen.getByRole('combobox', { name: /Section/ }), 'Skills');
    const skills = block('Skills: 2 skills');
    fireEvent.click(within(skills).getByRole('button', { name: 'Copy skill Leadership' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Leadership'));
    // One skill is not the whole field, so it still counts as not copied.
    expect(within(skills).getByText('Not copied yet')).toBeInTheDocument();
    fireEvent.click(within(skills).getByRole('button', { name: 'Copy all Skills' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Python\nLeadership'));
    expect(await within(skills).findByText('Copied')).toBeInTheDocument();
    expect(within(block('Skills: 2 skills')).queryByText('Not copied yet')).not.toBeInTheDocument();
  });

  it('suggests media and links for an entry, with the links ready to copy', async () => {
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    const project = block('Projects: Engine (v2)');
    expect(within(project).getByText('Media and links to add')).toBeInTheDocument();
    expect(within(project).getByText(/A demo video of 30 to 60 seconds/)).toBeInTheDocument();
    fireEvent.click(within(project).getByRole('button', { name: 'Copy link: github.com/ada/engine' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://github.com/ada/engine'));
    expect(within(project).getByRole('link', { name: /Open: github.com\/ada\/engine/ })).toHaveAttribute(
      'href',
      'https://github.com/ada/engine',
    );
  });

  it('pages through long lists', () => {
    const profile = {
      ...EXPORT_PROFILE,
      projects: Array.from({ length: 14 }, (_, index) => ({
        ...EXPORT_PROFILE.projects[0],
        _id: `p${index}`,
        name: { en: `Project ${index}` },
      })),
    } as unknown as ProfessionalProfile;
    render(<LinkedInExportView api={api} profile={profile} />);
    chooseOption(screen.getByRole('combobox', { name: /Section/ }), 'Projects');
    expect(screen.getAllByRole('article')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('switches between the profile sections and the post with tabs, without section pills', async () => {
    render(
      <main>
        <LinkedInExportView api={api} profile={EXPORT_PROFILE} />
      </main>,
    );
    const sections = screen.getByRole('tab', { name: 'Profile sections' });
    expect(sections).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Profile sections');
    // Sections are picked in the list's Section filter only.
    expect(screen.queryByRole('button', { name: 'All sections' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Projects' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Language of the LinkedIn export' })).toBeInTheDocument();

    sections.focus();
    fireEvent.keyDown(sections, { key: 'ArrowRight' });
    const post = screen.getByRole('tab', { name: 'Announcement post' });
    expect(post).toHaveFocus();
    expect(post).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Announcement post');
    expect(screen.queryByRole('group', { name: 'Language of the LinkedIn export' })).not.toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.keyDown(post, { key: 'Home' });
    expect(sections).toHaveAttribute('aria-selected', 'true');
  });

  it('says when everything matches the last copies', async () => {
    const profile = {
      ...EXPORT_PROFILE,
      i18n_strings: { tagline: { en: 'Analyst' }, about: {} },
      experiences: [],
      education: [],
      projects: [],
      volunteering: [],
      achievements: [],
      skills: [],
      languages: [],
    } as ProfessionalProfile;
    render(<LinkedInExportView api={api} profile={profile} />);
    expect(screen.getByText('1 field differs from what you last copied.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy Headline' }));
    expect(
      await screen.findByText('Everything here matches what you last copied.'),
    ).toBeInTheDocument();
  });

  it('says when there is nothing to export and hides the profile link without one', () => {
    const profile = {
      ...EXPORT_PROFILE,
      contact: { ...EXPORT_PROFILE.contact, linkedin: '' },
      i18n_strings: { tagline: {}, about: {} },
      experiences: [],
      education: [],
      projects: [],
      volunteering: [],
      achievements: [],
      skills: [],
      languages: [],
    } as ProfessionalProfile;
    render(<LinkedInExportView api={api} profile={profile} />);
    expect(screen.getByText('Your Career Database has nothing to export yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Open my LinkedIn profile/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Announcement post' }));
    expect(screen.getByText(/to draft a post about it/)).toBeInTheDocument();
  });

  it('switches language and flags fields over LinkedIn’s limits', () => {
    const profile = {
      ...EXPORT_PROFILE,
      i18n_strings: { ...EXPORT_PROFILE.i18n_strings, tagline: { en: 'x'.repeat(230), fr: 'Programmeuse' } },
      experiences: [],
    } as ProfessionalProfile;
    render(<LinkedInExportView api={api} profile={profile} />);
    expect(screen.getByText('230 / 220 — 10 over LinkedIn’s limit')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'fr' }));
    expect(screen.getByText('Programmeuse')).toBeInTheDocument();
  });

  it('writes a project in every language at once, and can go back in all of them', async () => {
    const { unmount } = render(
      <main>
        <LinkedInExportView
          api={api}
          profile={EXPORT_PROFILE}
          provider="gemini"
          geminiTier="free"
        />
      </main>,
    );
    const project = () => within(block('Projects: Engine (v2)'));
    expect(
      within(block('Experience: Engineer')).queryByRole('button', { name: /Write with AI/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      project().getByRole('button', { name: 'Write with AI in all languages: Engine (v2)' }),
    );
    expect(project().getByRole('status')).toHaveTextContent('Writing');
    expect(
      screen.getByRole('button', { name: 'Write with AI in all languages: Notes' }),
    ).toBeDisabled();
    const language = (name: string) => screen.getByRole('button', { name });
    expect(language('fr')).not.toHaveAccessibleDescription();

    expect(await project().findByText(/Context & Challenge: A 36h sprint/)).toBeInTheDocument();
    expect(draftLinkedInText.mock.calls[0][0]).toEqual({
      section: 'projects',
      item_id: 'p1',
      provider: 'gemini',
      gemini_tier: 'free',
    });
    expect(project().getByText('Written by AI')).toBeInTheDocument();
    expect(project().getByText('Check the number 99.')).toBeInTheDocument();
    expect(
      project().getByRole('button', { name: 'Rewrite with AI in all languages: Engine (v2)' }),
    ).toBeEnabled();

    // One press wrote every language, and the language switch says so.
    for (const code of ['en', 'fr', 'pt-br']) {
      expect(language(code)).toHaveAccessibleDescription('1 text written by AI');
    }
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(language('fr'));
    expect(project().getByText(/Contexte et enjeu.*Un sprint de 36 h/)).toBeInTheDocument();
    expect(project().getByText('Check the number 99.')).toBeInTheDocument();
    expect(draftLinkedInText).toHaveBeenCalledTimes(1);

    // The texts are still there next time, and a change in one language concerns them all.
    unmount();
    const [engine] = EXPORT_PROFILE.projects;
    const changed = {
      ...EXPORT_PROFILE,
      projects: [
        { ...engine, briefDescription: { ...engine.briefDescription, fr: 'Réécrit.' } },
      ],
    } as ProfessionalProfile;
    render(<LinkedInExportView api={api} profile={changed} />);
    expect(project().getByText(/changed in your Career Database since/)).toBeInTheDocument();
    fireEvent.click(
      project().getByRole('button', {
        name: 'Use my Career Database text in all languages for Description',
      }),
    );
    expect(project().queryByText('Written by AI')).not.toBeInTheDocument();
    fireEvent.click(language('fr'));
    expect(project().getByText('Réécrit.')).toBeInTheDocument();
    expect(language('fr')).not.toHaveAccessibleDescription();
  });

  it('says why a text could not be written, and stops on request', async () => {
    draftLinkedInText.mockRejectedValueOnce(new Error('The model returned an empty answer.'));
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    const write = () =>
      screen.getByRole('button', { name: 'Write with AI in all languages: Ada Lovelace' });
    fireEvent.click(write());
    expect(await screen.findByRole('alert')).toHaveTextContent('empty answer');

    draftLinkedInText.mockImplementationOnce(
      (_payload: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    fireEvent.click(write());
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(write()).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Neither a failure nor a stop leaves a text in any language.
    expect(screen.queryByText('Written by AI')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'fr' })).not.toHaveAccessibleDescription();
  });

  const openPosts = () =>
    fireEvent.click(screen.getByRole('tab', { name: 'Announcement post' }));
  const postText = () => screen.getByRole('textbox', { name: 'Post draft' });

  it('drafts, edits and copies an announcement post', async () => {
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    openPosts();
    // Each language has its own block, so the profile-wide language is out of the way.
    expect(screen.queryByRole('group', { name: 'Language of the LinkedIn export' })).toBeNull();
    expect(postText()).toHaveTextContent(/^New project: Engine \(v2\)/);
    expect(postText().querySelector('strong')).toHaveTextContent('New project: Engine (v2)');
    expect(screen.getByText(/ \/ 10,000$/)).toBeInTheDocument();

    chooseOption(screen.getByRole('combobox', { name: 'Entry to announce' }), 'Experiences · Engineer · Acme');
    expect(postText()).toHaveTextContent(/^New role: Engineer at Acme/);
    const english = screen.getByRole('button', { name: 'English' });
    fireEvent.click(english);
    expect(english).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Portuguese' }));
    expect(postText()).toHaveTextContent(/\[🇺🇸 EN\].*\[🇧🇷 PT-BR\]\s*Novo cargo: Engineer em Acme/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Links at the end (one per line)' }), {
      target: { value: 'https://youtu.be/x' },
    });
    expect(postText()).toHaveTextContent('▶️ Demo: https://youtu.be/x');
    // A link that leads nowhere is named once the field is left.
    const links = screen.getByRole('textbox', { name: 'Links at the end (one per line)' });
    fireEvent.focus(links);
    fireEvent.change(links, { target: { value: 'https://youtu.be/x https://youtu' } });
    expect(links).toBeValid();
    fireEvent.blur(links);
    expect(links).toBeInvalid();
    expect(links).toHaveAccessibleDescription('Not a web address: https://youtu');
    fireEvent.change(links, { target: { value: 'https://youtu.be/x' } });
    expect(links).toBeValid();

    postText().innerHTML = 'My <strong>own</strong> words';
    fireEvent.input(postText());
    expect(screen.getByRole('button', { name: 'Portuguese' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Copy post' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenLastCalledWith('My own words');
    // The formatted copy keeps the bold that LinkedIn pastes; no special-letter variant.
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Discard my edits' }));
    expect(postText()).toHaveTextContent('Novo cargo: Engineer em Acme');
  });

  it('writes a post with the notes given, and remembers it', async () => {
    const { unmount } = render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    openPosts();
    fireEvent.change(screen.getByRole('textbox', { name: 'Anything to include? (optional)' }), {
      target: { value: 'With Grace.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'French' }));
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI: Engine (v2)' }));
    expect(await screen.findByText('Check the number 36.')).toBeInTheDocument();
    expect(draftLinkedInPost.mock.calls[0][0]).toEqual({
      section: 'projects',
      item_id: 'p1',
      locales: ['en', 'fr'],
      notes: 'With Grace.',
    });
    await waitFor(() => expect(postText()).toHaveTextContent('⚡ 36 hours, 1 engine'));
    expect(postText()).toHaveTextContent('#Engine');
    expect(screen.getByText(/Not written yet: French/)).toBeInTheDocument();

    unmount();
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    openPosts();
    expect(postText()).toHaveTextContent('⚡ 36 hours, 1 engine');
    fireEvent.click(screen.getByRole('button', { name: 'Use my Career Database text' }));
    expect(postText()).toHaveTextContent('New project: Engine (v2)');
    expect(screen.queryByText('Check the number 36.')).not.toBeInTheDocument();

    draftLinkedInPost.mockRejectedValueOnce(new Error('No connection'));
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI: Engine (v2)' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('reports clipboard failures without remembering the copy', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<LinkedInExportView api={api} profile={EXPORT_PROFILE} />);
    const intro = block(INTRO);
    fireEvent.click(within(intro).getByRole('button', { name: 'Copy Headline' }));
    expect(await within(intro).findByText('Copy failed')).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Announcement post' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy post' }));
    // The button's name follows its text, so voice control and screen readers find what is shown.
    expect(await screen.findByRole('button', { name: 'Copy failed post' })).toBeInTheDocument();
  });
});
