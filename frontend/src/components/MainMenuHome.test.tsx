import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Overview, ProfessionalProfile, ProfileSectionCounts } from '../api/profileTypes';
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

interface Shown {
  counts?: ProfileSectionCounts | null;
  studioBusy?: boolean;
  profile?: ProfessionalProfile | null;
  overview?: Overview | null;
}

function renderMenu({
  counts = COUNTS,
  studioBusy = false,
  profile = null,
  overview = null,
}: Shown = {}) {
  const handlers = {
    onOpenStudio: vi.fn(),
    onOpenIntake: vi.fn(),
    onOpenApplications: vi.fn(),
    onOpenDigest: vi.fn(),
    onOpenDatabase: vi.fn(),
  };
  render(
    <MainMenuHome
      profile={profile}
      counts={counts}
      overview={overview}
      studioBusy={studioBusy}
      {...handlers}
    />,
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
    renderMenu({ counts: null, studioBusy: true });
    expect(screen.getByRole('heading', { name: 'Career Architect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skills' })).toBeInTheDocument();
    expect(screen.getByText('Every resume and cover letter you generated.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Document Studio/ })).toHaveTextContent(
      'Generation running',
    );
  });

  const applications = () => screen.getByRole('button', { name: /^Applications/ });

  it('says whose turn it is with the applications, by color and in words', () => {
    renderMenu({ overview: { your_turn: 3, waiting: 12, last_look_at: '' } });
    expect(applications()).toHaveTextContent('Your turn: 3 Waiting for an answer: 12');
    expect(applications()).toHaveClass('border-l-amber-500');
    expect(screen.queryByText(/Last look/)).not.toBeInTheDocument();
  });

  it('is calmer when nothing waits for the person', () => {
    renderMenu({ overview: { your_turn: 0, waiting: 1, last_look_at: '' } });
    expect(applications()).toHaveTextContent('Waiting for an answer: 1');
    expect(applications()).not.toHaveTextContent('Your turn');
    expect(applications()).toHaveClass('border-l-sky-500');
  });

  it.each([null, { your_turn: 0, waiting: 0, last_look_at: '' }])(
    'says nothing about applications before it knows, and when none is open',
    (overview) => {
      renderMenu({ overview });
      expect(applications()).not.toHaveTextContent(/Your turn|Waiting/);
      expect(applications()).toHaveClass('border-l-border-subtle');
    },
  );

  it('says when jobs were last looked for', () => {
    renderMenu({ overview: { your_turn: 0, waiting: 0, last_look_at: '2026-12-28T12:00:00+00:00' } });
    expect(screen.getByRole('button', { name: /^Job Digest/ })).toHaveTextContent(
      'Last look on December 28, 2026',
    );
  });

  it('counts the entries that still need something, and only those', () => {
    const profile = {
      projects: [
        { _id: 'a', name: { en: 'Kite' }, briefDescription: { en: 'Flies.' } },
        { _id: 'b', name: { en: 'Boat' } },
        { _id: 'c', name: { en: 'Cart' } },
      ],
      languages: [{ _id: 'd', language: { en: 'French' } }],
    } as unknown as ProfessionalProfile;
    renderMenu({ profile });
    expect(screen.getByRole('button', { name: /^Projects 15 ?; ?2 to complete$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Languages 3' })).toBeInTheDocument();
  });
});
