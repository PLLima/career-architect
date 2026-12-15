import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StudioApiClient } from '../../api/client';
import type {
  ProfessionalProfile,
  ProfileSectionCounts,
  ProfileSectionName,
} from '../../api/profileTypes';
import { CareerDatabaseView } from './CareerDatabaseView';
import {
  PROFILE_SECTIONS,
  createEmptySectionItem,
  itemMatchesSearch,
  pickLocalized,
  summarizeSectionItem,
} from './sectionMeta';

function makeSeedProfile(): ProfessionalProfile {
  return {
    _id: '6a997dee4142bcbd49a90bc4',
    name: 'Ada Lovelace',
    contact: {
      email: 'ada@example.com',
      phone: '+33 6 00 00 00 00',
      website: 'https://ada.dev',
      linkedin: 'https://linkedin.com/in/ada',
      github: 'https://github.com/ada',
    },
    location: {
      en: 'Paris Area, France',
      fr: 'Région parisienne, France',
      'pt-br': 'Região de Paris, França',
    },
    metadata: {
      profilePicturePath: 'profile-photo-default.jpg',
      defaultLanguage: 'en',
      resumeMaxPages: 1,
    },
    i18n_strings: {
      tagline: { en: 'Systems Engineer', fr: 'Ingénieure', 'pt-br': 'Engenheira' },
      about: { en: 'Builder.', fr: 'Conceptrice.', 'pt-br': 'Construtora.' },
    },
    focusAreas: [
      {
        _id: 'fa-1',
        icon: 'Cpu',
        title: { en: 'Embedded Systems' },
        description: { en: 'Real-time C++ firmware.' },
        metadata: { displayOrder: 1, isActive: true },
      },
    ],
    skills: [
      {
        _id: 'skill-py',
        category: 'Hard Skill',
        subCategory: 'Languages',
        name: { en: 'Python', fr: 'Python', 'pt-br': 'Python' },
        proficiencyLevel: 5,
        metadata: { displayOrder: 1 },
      },
      {
        _id: 'skill-cpp',
        category: 'Hard Skill',
        subCategory: 'Languages',
        name: { en: 'C++', fr: 'C++', 'pt-br': 'C++' },
        proficiencyLevel: 4,
        metadata: { displayOrder: 2 },
      },
    ],
    languages: [
      {
        _id: 'lang-1',
        language: { en: 'French', fr: 'Français' },
        level: { en: 'Fluent - C1' },
        frameworkOrStandard: 'CEFR',
        metadata: { displayOrder: 1 },
      },
    ],
    experiences: [
      {
        _id: 'exp-1',
        companyUrl: 'https://acme.test',
        timeline: { startDate: '2024-01', endDate: null },
        metadata: { showOnWebsite: true },
        title: { en: 'Software Engineer', fr: 'Ingénieure Logiciel' },
        company: { en: 'Acme Corp' },
        location: { en: 'Paris' },
        briefDescription: { en: 'Built APIs.' },
        detailedDescription: { en: ['Built fast APIs.'] },
        techStackRefs: ['skill-py'],
      },
    ],
    education: [
      {
        _id: 'edu-1',
        institutionUrl: 'https://centralesupelec.fr',
        timeline: {
          startDate: '2025-09',
          courseworkEndDate: '2027-06',
          endDate: '2028-12',
        },
        metadata: { ongoing: true, showOnWebsite: true, type: 'Master' },
        degree: { en: 'Master of Engineering' },
        institution: { en: 'CentraleSupélec' },
        country: { en: 'France' },
        briefDescription: { en: 'Double degree.' },
        highlights: { en: ['BRAFITEC'] },
        detailedDescription: { en: ['Data Science'] },
        resumeDescription: { en: 'Awarded BRAFITEC.' },
      },
    ],
    projects: [
      {
        _id: 'proj-1',
        url: 'https://github.com/ada/engine',
        timeline: { startDate: '2026-06', endDate: '2026-06' },
        metadata: { showOnWebsite: true, priorityScore: 10 },
        name: { en: 'Corrosion Risk Model' },
        briefDescription: { en: 'Calibrated risk ML pipeline.' },
        detailedDescription: { en: ['0.18266 Brier score.'] },
        techStackRefs: ['skill-py', 'skill-cpp'],
      },
    ],
    volunteering: [
      {
        _id: 'vol-1',
        organizationUrl: 'https://helpout.test',
        timeline: { startDate: '2026-09', endDate: '2026-10' },
        metadata: { showOnWebsite: true },
        roleTitle: { en: 'Outreach Volunteer' },
        organization: { en: 'Help Out' },
        location: { en: 'Paris' },
        briefDescription: { en: 'Nocturnal patrols.' },
        detailedDescription: { en: ['6 patrols.'] },
      },
    ],
    achievements: [
      {
        _id: 'ach-1',
        link: 'https://hack.test',
        dateIssued: ['2026-06', '2025-09'],
        metadata: {
          displayTitle: { en: 'Top 10 Finalist' },
          linkText: { en: 'View Proof' },
          showOnWebsite: true,
        },
        event: { en: 'Airbus Hackathon' },
        eventType: { en: 'Hackathon' },
        awardOrRole: { en: 'Top 10' },
        issuer: { en: 'Airbus & IBM' },
      },
    ],
    interests: [
      {
        _id: 'int-1',
        title: { en: 'Chess' },
        description: { en: 'Strategic puzzles.' },
        metadata: { showOnWebsite: true, displayOrder: 1 },
      },
    ],
  };
}

function countsFromProfile(profile: ProfessionalProfile): ProfileSectionCounts {
  return {
    focusAreas: profile.focusAreas.length,
    skills: profile.skills.length,
    languages: profile.languages.length,
    experiences: profile.experiences.length,
    education: profile.education.length,
    projects: profile.projects.length,
    volunteering: profile.volunteering.length,
    achievements: profile.achievements.length,
    interests: profile.interests.length,
    resumes: 1,
    coverLetters: 1,
  };
}

describe('sectionMeta helpers', () => {
  it('summarizes and builds default payloads across all 9 sections and resolves fallbacks', () => {
    expect(pickLocalized(undefined)).toBe('');
    expect(pickLocalized({ fr: 'Bonjour' }, 'en')).toBe('Bonjour');
    expect(pickLocalized({ de: 'Hallo' }, 'en')).toBe('Hallo');

    const profile = makeSeedProfile();
    for (const sec of PROFILE_SECTIONS) {
      const empty = createEmptySectionItem(sec.key);
      expect(summarizeSectionItem(sec.key, empty, 'en').title).toBeTruthy();
      const seeded = (profile[sec.key] as unknown as Record<string, unknown>[])[0];
      expect(summarizeSectionItem(sec.key, seeded, 'en').title).toBeTruthy();
    }

    const skillMap = new Map([['skill-py', 'Python']]);
    expect(
      itemMatchesSearch(
        profile.projects[0] as unknown as Record<string, unknown>,
        'python',
        skillMap,
      ),
    ).toBe(true);
    expect(
      itemMatchesSearch(
        profile.projects[0] as unknown as Record<string, unknown>,
        'nonexistent-xyz',
        skillMap,
      ),
    ).toBe(false);
  });
});

describe('CareerDatabaseView', () => {
  it('loads Profile Core, saves updates, performs CRUD across sections, archives, and deploys', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    let currentProfile = makeSeedProfile();
    const onOpenStudio = vi.fn();
    const onProfileSynced = vi.fn();

    vi.spyOn(api, 'fetchProfile').mockImplementation(async () => ({
      profile: structuredClone(currentProfile),
      counts: countsFromProfile(currentProfile),
    }));

    const updateCoreSpy = vi
      .spyOn(api, 'updateProfileCore')
      .mockImplementation(async (payload) => {
        currentProfile = {
          ...currentProfile,
          name: payload.name,
          contact: payload.contact,
          location: payload.location,
          metadata: payload.metadata,
          i18n_strings: payload.i18n_strings,
        };
        return {
          profile: structuredClone(currentProfile),
          counts: countsFromProfile(currentProfile),
        };
      });

    const createSpy = vi
      .spyOn(api, 'createProfileSectionItem')
      .mockImplementation(async (section: ProfileSectionName, payload) => {
        const created = { _id: `new-${section}`, ...payload };
        (currentProfile[section] as unknown as Record<string, unknown>[]).push(
          created,
        );
        return {
          section,
          item_id: created._id,
          item: created,
          profile: structuredClone(currentProfile),
          counts: countsFromProfile(currentProfile),
        };
      });

    const updateSpy = vi
      .spyOn(api, 'updateProfileSectionItem')
      .mockImplementation(async (section, itemId, payload) => {
        const arr = currentProfile[section] as unknown as Record<string, unknown>[];
        const idx = arr.findIndex((it) => it._id === itemId);
        const updated = { _id: itemId, ...payload };
        if (idx >= 0) {
          arr[idx] = updated;
        }
        return {
          section,
          item_id: itemId,
          item: updated,
          profile: structuredClone(currentProfile),
          counts: countsFromProfile(currentProfile),
        };
      });

    const deleteSpy = vi
      .spyOn(api, 'deleteProfileSectionItem')
      .mockImplementation(async (section, itemId) => {
        const arr = currentProfile[section] as unknown as Record<string, unknown>[];
        currentProfile = {
          ...currentProfile,
          [section]: arr.filter((it) => it._id !== itemId),
        };
        return {
          section,
          item_id: itemId,
          deleted: true,
          cleaned_skill_refs: section === 'skills' ? 2 : 0,
          profile: structuredClone(currentProfile),
          counts: countsFromProfile(currentProfile),
        };
      });

    vi.spyOn(api, 'fetchArchivedDocuments').mockResolvedValue({
      resumes: [
        {
          id: 'res-1',
          collection: 'resumes',
          target_language: 'en',
          target_role: 'Quant Analyst',
          target_company: 'JPMorganChase',
          target_country: 'France',
          template_used: 'targeted_resume',
          generated_at: '2026-12-14T18:00:00Z',
          pdf_url: 'https://res.cloudinary.com/demo/raw/upload/r1.pdf',
          has_latex: true,
        },
      ],
      cover_letters: [],
    });

    const delDocSpy = vi.spyOn(api, 'deleteArchivedDocument').mockResolvedValue({
      collection: 'resumes',
      doc_id: 'res-1',
      deleted: true,
      cloudinary_deleted: true,
    });

    const deploySpy = vi.spyOn(api, 'deployPortfolio').mockResolvedValue({
      triggered: true,
      detail: 'Triggered PLL-Portfolio rebuild workflow on GitHub Actions.',
    });

    render(
      <CareerDatabaseView
        api={api}
        githubDeployConfigured={true}
        onOpenStudio={onOpenStudio}
        onProfileSynced={onProfileSynced}
      />,
    );

    // 1. Edit & save Profile Core (including locale switch to FR)
    const nameInput = await screen.findByLabelText(/Full Name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Ada Byron');
    await user.click(screen.getByRole('button', { name: 'fr' }));
    await user.click(screen.getByRole('button', { name: /Save Core Profile/i }));
    await screen.findByText(/Profile core saved to MongoDB/i);
    expect(updateCoreSpy).toHaveBeenCalledTimes(1);

    // 2. Experiences: open Edit modal, add/edit/remove bullet, toggle linked skill, save
    await user.click(screen.getByRole('button', { name: /Experiences/i }));
    await screen.findByText('Software Engineer');
    await user.click(screen.getByRole('button', { name: /Edit Software Engineer/i }));
    await screen.findByTestId('section-item-modal');
    await user.click(screen.getByRole('button', { name: /Add bullet/i }));
    const bullet2 = screen.getByRole('textbox', {
      name: /Detailed Bullets bullet 2/i,
    });
    fireEvent.change(bullet2, { target: { value: 'Reduced latency by 30%.' } });
    await user.click(screen.getByLabelText(/Remove Detailed Bullets bullet 2/i));
    await user.type(screen.getByLabelText(/Filter linked skills/i), 'C++');
    await user.click(screen.getByRole('button', { name: 'C++' }));
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await screen.findByText(/Updated entry in experiences/i);
    expect(updateSpy).toHaveBeenCalledWith(
      'experiences',
      'exp-1',
      expect.objectContaining({ techStackRefs: ['skill-py', 'skill-cpp'] }),
    );

    // 3. Achievements: add new item with DateListEditor add/remove date
    await user.click(screen.getByRole('button', { name: /Achievements/i }));
    await user.click(screen.getByRole('button', { name: /Add Achievement/i }));
    await user.type(screen.getByLabelText(/Add issue date/i), '2026-12');
    await user.click(screen.getByRole('button', { name: /Add Date/i }));
    await user.click(screen.getByRole('button', { name: /Remove date 2026-12/i }));
    await user.click(screen.getByRole('button', { name: /Create Entry/i }));
    await screen.findByText(/Added new entry to achievements/i);
    expect(createSpy).toHaveBeenCalledWith('achievements', expect.any(Object));

    // 4. Open Add modal for remaining sections to verify all 9 schemas render cleanly
    for (const label of [
      'Projects',
      'Education',
      'Skills',
      'Languages',
      'Focus Areas',
      'Volunteering',
      'Interests',
    ]) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
      const addBtn = screen.getByRole('button', { name: /^Add /i });
      await user.click(addBtn);
      await screen.findByTestId('section-item-modal');
      await user.click(screen.getByRole('button', { name: /Close modal/i }));
    }

    // 5. Skills: search & delete skill with dangling ref cleanup notice
    await user.click(screen.getByRole('button', { name: /^Skills/i }));
    await user.type(screen.getByLabelText(/Search Skills/i), 'Python');
    await user.click(screen.getByRole('button', { name: /Delete Python/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Delete/i }));
    await screen.findByText(/Cleaned 2 dangling skill reference/i);
    expect(deleteSpy).toHaveBeenCalledWith('skills', 'skill-py');

    // 6. Saved Documents Archive: open + delete resume record
    await user.click(screen.getByRole('button', { name: /Saved Documents/i }));
    await screen.findByText('Quant Analyst');
    await user.click(screen.getByRole('button', { name: /Delete Quant Analyst/i }));
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => {
      expect(delDocSpy).toHaveBeenCalledWith('resumes', 'res-1');
    });

    // 7. Deploy pllima.com & Open Document Studio button
    await user.click(screen.getByRole('button', { name: /Deploy pllima\.com/i }));
    await screen.findByText(/Triggered PLL-Portfolio rebuild/i);
    expect(deploySpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Open Document Studio/i }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
  });

  it('surfaces backend fetch and validation errors cleanly', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchProfile')
      .mockRejectedValueOnce(new Error('MongoDB connection refused'))
      .mockResolvedValueOnce({
        profile: makeSeedProfile(),
        counts: countsFromProfile(makeSeedProfile()),
      });
    vi.spyOn(api, 'createProfileSectionItem').mockRejectedValueOnce(
      new Error('timeline.startDate: Invalid YearMonth'),
    );

    render(
      <CareerDatabaseView
        api={api}
        initialSection="interests"
        githubDeployConfigured={false}
        onOpenStudio={() => {}}
      />,
    );

    await screen.findByText(/MongoDB connection refused/i);
    await user.click(screen.getByRole('button', { name: /Refresh/i }));
    await screen.findByText('Chess');

    await user.click(screen.getByRole('button', { name: /Add Interest/i }));
    await user.click(screen.getByRole('button', { name: /Create Entry/i }));
    await screen.findByText(/Invalid YearMonth/i);
  });
});
