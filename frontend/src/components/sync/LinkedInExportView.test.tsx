import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfessionalProfile } from '../../api/profileTypes';
import { EXPORT_PROFILE } from '../../test/exportProfile';
import { chooseOption } from '../../test/selectMenu';
import { snapshotKey } from '../../utils/linkedinSnapshot';
import { LinkedInExportView } from './LinkedInExportView';

const STORAGE_KEY = 'career-architect:linkedin-copied:v1';

const HEADLINE = 'Engineer @ Acme | Algorithms | Compilers';
const INTRO = 'Headline & About: Ada Lovelace';

const block = (name: string) => screen.getByRole('article', { name });

describe('LinkedInExportView', () => {
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('lists copy blocks with limits and remembers what was copied', async () => {
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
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

  it('shows what changed since the last copy', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [snapshotKey('en', 'intro:profile', 'headline')]: 'Engineer @ | Algorithms | Compilers' }),
    );
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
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
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(screen.getByTestId('linkedin-diff').querySelector('del')?.textContent).toBe('Old ');
  });

  it('filters by section and to the blocks that still need copying', () => {
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    const about = within(block(INTRO)).getByText(/First paragraph with impact/).textContent ?? '';
    cleanup();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        [snapshotKey('en', 'intro:profile', 'headline')]: HEADLINE,
        [snapshotKey('en', 'intro:profile', 'about')]: about,
      }),
    );
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    chooseOption(screen.getByRole('combobox', { name: /Copy status/ }), 'To update on LinkedIn');
    expect(screen.queryByRole('article', { name: INTRO })).not.toBeInTheDocument();
    expect(block('Experience: Engineer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Headline & About' }));
    expect(block(INTRO)).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Experience: Engineer' })).not.toBeInTheDocument();
    expect(screen.getByText(/fields differ/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All sections' }));
    expect(block('Languages: English')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'mentor' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing at all' } });
    expect(screen.getByText('No block matches your search and filters.')).toBeInTheDocument();
  });

  it('shows skills as pills that copy one by one or all together', async () => {
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Skills' }));
    const skills = block('Skills: 2 skills');
    fireEvent.click(within(skills).getByRole('button', { name: 'Copy skill Leadership' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Leadership'));
    // One skill is not the whole field, so it still counts as not copied.
    expect(within(skills).getByText('Not copied yet')).toBeInTheDocument();
    fireEvent.click(within(skills).getByRole('button', { name: 'Copy Skills' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Python\nLeadership'));
    expect(await within(skills).findByText('Copied')).toBeInTheDocument();
    expect(within(block('Skills: 2 skills')).queryByText('Not copied yet')).not.toBeInTheDocument();
  });

  it('suggests media and links for an entry, with the links ready to copy', async () => {
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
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
    render(<LinkedInExportView profile={profile} />);
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    expect(screen.getAllByRole('article')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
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
    render(<LinkedInExportView profile={profile} />);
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
    render(<LinkedInExportView profile={profile} />);
    expect(screen.getByText('Your Career Database has nothing to export yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Open my LinkedIn profile/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Announcement post' }));
    expect(screen.getByText(/to draft a post about it/)).toBeInTheDocument();
  });

  it('switches language and flags fields over LinkedIn’s limits', () => {
    const profile = {
      ...EXPORT_PROFILE,
      i18n_strings: { ...EXPORT_PROFILE.i18n_strings, tagline: { en: 'x'.repeat(230), fr: 'Programmeuse' } },
      experiences: [],
    } as ProfessionalProfile;
    render(<LinkedInExportView profile={profile} />);
    expect(screen.getByText('230 / 220 — 10 over LinkedIn’s limit')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'fr' }));
    expect(screen.getByText('Programmeuse')).toBeInTheDocument();
  });

  it('drafts, edits and copies an announcement post', async () => {
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Announcement post' }));
    const draft = screen.getByRole('textbox', { name: 'Post draft' }) as HTMLTextAreaElement;
    expect(draft.value.startsWith('New project: Engine (v2)')).toBe(true);
    expect(screen.getByText(/ \/ 10,000$/)).toBeInTheDocument();

    chooseOption(screen.getByRole('combobox', { name: 'Entry to announce' }), 'Experiences · Engineer · Acme');
    expect(draft.value.startsWith('New role: Engineer at Acme')).toBe(true);

    fireEvent.change(draft, { target: { value: 'My own words' } });
    expect(draft.value).toBe('My own words');
    fireEvent.click(screen.getByRole('button', { name: 'Copy post' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('My own words');

    fireEvent.click(screen.getByRole('button', { name: 'Discard my edits' }));
    expect(draft.value.startsWith('New role: Engineer at Acme')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'pt-br' }));
    expect(draft.value.startsWith('Novo cargo: Engineer em Acme')).toBe(true);

    fireEvent.change(draft, { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Copy post' })).toBeDisabled();
  });

  it('reports clipboard failures without remembering the copy', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    const intro = block(INTRO);
    fireEvent.click(within(intro).getByRole('button', { name: 'Copy Headline' }));
    expect(await within(intro).findByText('Copy failed')).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Announcement post' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy post' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy post' })).toHaveTextContent('Copy failed'));
  });
});
