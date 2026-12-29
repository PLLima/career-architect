import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileSectionCounts } from '../api/profileTypes';
import { databaseNavLabel, type DatabaseNavKey, PROFILE_SECTIONS } from './database/sectionMeta';
import { MainMenuHome } from './MainMenuHome';

const COUNTS: ProfileSectionCounts = {
  experiences: 7,
  projects: 15,
  education: 6,
  skills: 58,
  languages: 3,
  focusAreas: 4,
  volunteering: 2,
  achievements: 7,
  interests: 3,
  resumes: 76,
  coverLetters: 1,
  applications: 28,
};
const PLACES: DatabaseNavKey[] = [
  'core',
  ...PROFILE_SECTIONS.map((section) => section.key),
  'documents',
  'media',
  'github',
  'linkedin',
];

function renderMenu(counts: ProfileSectionCounts | null = COUNTS, studioBusy = false) {
  const handlers = {
    onOpenStudio: vi.fn(),
    onOpenIntake: vi.fn(),
    onOpenApplications: vi.fn(),
    onOpenDigest: vi.fn(),
    onOpenDatabase: vi.fn(),
  };
  render(
    <MainMenuHome profile={null} counts={counts} studioBusy={studioBusy} {...handlers} />,
  );
  return handlers;
}

describe('MainMenuHome', () => {
  it('opens every part of the app from exactly one button, under its own name', async () => {
    const user = userEvent.setup();
    const handlers = renderMenu();
    const { onOpenStudio, onOpenIntake, onOpenApplications, onOpenDatabase } = handlers;
    expect(screen.getAllByRole('button')).toHaveLength(PLACES.length + 4);

    for (const place of PLACES) {
      await user.click(
        screen.getByRole('button', { name: new RegExp(`^${databaseNavLabel(place)}`) }),
      );
      expect(onOpenDatabase).toHaveBeenLastCalledWith(place);
    }
    await user.click(screen.getByRole('button', { name: /^Document Studio/ }));
    await user.click(screen.getByRole('button', { name: /^Career Intake/ }));
    await user.click(screen.getByRole('button', { name: /^Applications/ }));
    await user.click(screen.getByRole('button', { name: /^Job Digest/ }));
    expect(onOpenApplications).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenDigest).toHaveBeenCalledTimes(1);
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
    expect(onOpenIntake).toHaveBeenCalledTimes(1);
  });

  it('counts the records next to their section and the documents by kind', () => {
    renderMenu();
    const records = within(screen.getByRole('region', { name: 'Career Database' }));
    expect(records.getByRole('button', { name: 'Skills 58' })).toBeInTheDocument();
    expect(records.getByRole('button', { name: 'Profile Core' })).toBeInTheDocument();
    expect(screen.getByText('76 resumes and 1 cover letter.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Applications/ })).toHaveTextContent(
      '28 applications: where each one stands',
    );
    expect(screen.queryByText('Generation running')).not.toBeInTheDocument();
  });

  it('works before the records are loaded and says when documents are being written', () => {
    renderMenu(null, true);
    expect(screen.getByRole('heading', { name: 'Career Architect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skills' })).toBeInTheDocument();
    expect(screen.getByText('Every resume and cover letter you generated.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Document Studio/ })).toHaveTextContent(
      'Generation running',
    );
  });
});
