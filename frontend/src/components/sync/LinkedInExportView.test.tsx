import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfessionalProfile } from '../../api/profileTypes';
import { EXPORT_PROFILE } from '../../test/exportProfile';
import { chooseOption } from '../../test/selectMenu';
import { snapshotKey } from '../../utils/linkedinSnapshot';
import { LinkedInExportView } from './LinkedInExportView';

const STORAGE_KEY = 'career-architect:linkedin-copied:v1';

const section = (name: string) => screen.getByRole('region', { name });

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
    const intro = section('Headline & About');
    expect(within(intro).getByText('Analytical engine programmer')).toBeInTheDocument();
    expect(within(intro).getByText('28 / 220')).toBeInTheDocument();
    expect(within(intro).getAllByText('Not copied yet')).toHaveLength(2);
    const pendingBefore = screen.getByText(/fields differ from what you last copied/).textContent;

    fireEvent.click(within(intro).getByRole('button', { name: 'Copy Headline' }));
    expect(await within(intro).findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('Analytical engine programmer');
    expect(within(intro).getAllByText('Not copied yet')).toHaveLength(1);
    expect(screen.getByText(/fields differ/).textContent).not.toBe(pendingBefore);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')).toEqual({
      [snapshotKey('en', 'intro:profile', 'headline')]: 'Analytical engine programmer',
    });

    // Dates are shown for reference, without a copy button.
    const experience = section('Experience');
    expect(within(experience).getByText('Jan 2024 – Present')).toBeInTheDocument();
    expect(within(experience).queryByRole('button', { name: 'Copy Dates' })).not.toBeInTheDocument();
  });

  it('shows what changed since the last copy', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [snapshotKey('en', 'intro:profile', 'headline')]: 'Analytical programmer' }),
    );
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    const intro = section('Headline & About');
    expect(within(intro).getByText('Changed since last copy')).toBeInTheDocument();
    fireEvent.click(within(intro).getByRole('button', { name: 'Show changes' }));
    const diff = within(intro).getByTestId('linkedin-diff');
    expect(diff.querySelector('ins')?.textContent).toBe('engine ');
    expect(diff.querySelector('del')).toBeNull();
    fireEvent.click(within(intro).getByRole('button', { name: 'Hide changes' }));
    expect(within(intro).queryByTestId('linkedin-diff')).not.toBeInTheDocument();
  });

  it('shows removed words in the diff', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ [snapshotKey('en', 'intro:profile', 'headline')]: 'Old Analytical engine programmer' }),
    );
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(screen.getByTestId('linkedin-diff').querySelector('del')?.textContent).toBe('Old ');
  });

  it('filters by section and to the blocks that still need copying', async () => {
    const copied = {
      [snapshotKey('en', 'intro:profile', 'headline')]: 'Analytical engine programmer',
      [snapshotKey('en', 'intro:profile', 'about')]: 'First paragraph with impact.\n\nSecond one.',
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(copied));
    render(<LinkedInExportView profile={EXPORT_PROFILE} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Only blocks to update/ }));
    expect(screen.queryByRole('region', { name: 'Headline & About' })).not.toBeInTheDocument();
    expect(section('Experience')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Headline & About' }));
    expect(screen.getByText('Nothing changed since your last copies.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Only blocks to update/ }));
    expect(section('Headline & About')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Experience' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All sections' }));
    expect(section('Languages')).toBeInTheDocument();
  });

  it('says when everything matches the last copies', () => {
    const profile = {
      ...EXPORT_PROFILE,
      experiences: [],
      education: [],
      projects: [],
      volunteering: [],
      achievements: [],
      skills: [],
      languages: [],
    } as ProfessionalProfile;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        [snapshotKey('en', 'intro:profile', 'headline')]: 'Analytical engine programmer',
        [snapshotKey('en', 'intro:profile', 'about')]: 'First paragraph with impact.\n\nSecond one.',
      }),
    );
    render(<LinkedInExportView profile={profile} />);
    expect(screen.getByText('Everything here matches what you last copied.')).toBeInTheDocument();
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
    } as ProfessionalProfile;
    render(<LinkedInExportView profile={profile} />);
    expect(screen.getByText('230 / 220 — 10 over LinkedIn’s limit')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'fr' }));
    expect(screen.getByText('Programmeuse')).toBeInTheDocument();
    expect(screen.getByText('Skills (one per line)').closest('div')?.parentElement).toHaveTextContent(
      /characters/,
    );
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
    const intro = section('Headline & About');
    fireEvent.click(within(intro).getByRole('button', { name: 'Copy Headline' }));
    expect(await within(intro).findByText('Copy failed')).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Announcement post' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy post' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy post' })).toHaveTextContent('Copy failed'));
  });
});
