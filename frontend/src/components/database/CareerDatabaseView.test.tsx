import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StudioApiClient } from '../../api/client';
import type {
  ProfessionalProfile,
  ProfileSectionCounts,
  ProfileSectionName,
} from '../../api/profileTypes';
import { keptDraftOf } from '../../hooks/useKeptDraft';
import { CareerDatabaseView } from './CareerDatabaseView';
import {
  PROFILE_SECTIONS,
  createEmptySectionItem,
  itemMatchesSearch,
  localizedIn,
  pickLocalized,
} from './sectionMeta';
import { fillRequired } from '../../test/fillRequired';
import { chooseOption } from '../../test/selectMenu';
import { ENTRY_DRAFT_KEY } from '../../utils/workKeys';

function makeSeedProfile(): ProfessionalProfile {
  return {
    _id: '6a997dee4142bcbd49a90bc4',
    name: 'Ada Lovelace',
    contact: {
      email: 'ada@example.com',
      phone: '+33 6 00 00 00 00',
      website: 'ada.dev',
      linkedin: 'linkedin.com/in/ada',
      github: 'github.com/ada',
    },
    location: {
      en: 'Paris Area, France',
      fr: 'Région parisienne, France',
      'pt-br': 'Região de Paris, França',
    },
    metadata: {
      profilePicturePath: 'https://img.example.com/ada/photo.jpg',
      defaultLanguage: 'en',
      resumeMaxPages: 1,
    },
    i18n_strings: {
      tagline: { en: 'Systems Engineer', fr: 'Ingénieure', 'pt-br': 'Engenheira' },
      about: {
        en: 'Experienced *Systems* and **Quantitative** builder.',
        fr: 'Conceptrice *Systèmes*.',
        'pt-br': 'Construtora *Sistemas*.',
      },
    },
    focusAreas: [
      {
        _id: 'fa-1',
        icon: 'cpu',
        title: { en: 'Embedded Systems' },
        description: { en: 'Real-time *C++* firmware.' },
        metadata: { displayOrder: 1, isActive: true },
      },
    ],
    skills: [
      {
        _id: 'skill-py',
        category: 'hard_skill',
        subCategory: 'Languages',
        name: { en: 'Python', fr: 'Python', 'pt-br': 'Python' },
        proficiencyLevel: 5,
        metadata: { displayOrder: 1 },
      },
      {
        _id: 'skill-comm',
        category: 'soft_skill',
        subCategory: 'Soft Skills',
        name: { en: 'Communication', fr: 'Communication', 'pt-br': 'Comunicação' },
        proficiencyLevel: 4,
        metadata: { displayOrder: 2 },
      },
    ],
    languages: [
      {
        _id: 'lang-1',
        language: { en: 'French', fr: 'Français' },
        level: { en: 'Fluent – C1', fr: 'Courant – C1', 'pt-br': 'Fluente – C1' },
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
        briefDescription: { en: 'Built *low-latency* **REST** APIs.' },
        detailedDescription: { en: ['Built *fast* APIs.'] },
        techStackRefs: ['skill-py', 'skill-comm'],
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
        metadata: { ongoing: true, showOnWebsite: true, type: 'language_course' },
        degree: { en: 'Master of Engineering' },
        institution: { en: 'CentraleSupélec' },
        country: { en: 'France' },
        briefDescription: { en: 'Double degree.' },
        highlights: { en: ['BRAFITEC'] },
        detailedDescription: { en: ['Data Science'] },
        resumeDescription: { en: 'Awarded *BRAFITEC*.' },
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
        techStackRefs: ['skill-py'],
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
    applications: 0,
  };
}

describe('sectionMeta helpers', () => {
  it('finds a text in the language asked for, or else in one that there is', () => {
    expect(pickLocalized(undefined)).toBe('');
    expect(pickLocalized({ fr: 'Bonjour' }, 'en')).toBe('Bonjour');
    expect(pickLocalized({ de: 'Hallo' }, 'en')).toBe('Hallo');
    expect(localizedIn({ en: ' ', 'pt-br': 'Olá ' }, 'fr')).toEqual({ text: 'Olá', lang: 'pt-br' });
    expect(localizedIn({}, 'fr')).toEqual({ text: '', lang: 'fr' });
  });

  it('starts a new entry of each section, and searches the stored ones', () => {
    const profile = makeSeedProfile();
    for (const { key } of PROFILE_SECTIONS) {
      const stored = Object.keys(profile[key][0]).filter((name) => name !== '_id');
      expect(Object.keys(createEmptySectionItem(key)).sort()).toEqual(stored.sort());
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

const savedNotice = () => screen.getByTestId('baseline-rebuild-prompt');
const expectSaved = (text: RegExp | string) =>
  waitFor(() => expect(savedNotice()).toHaveTextContent(text));

function setupDatabaseMockApi(
  adjustProfile: (profile: ProfessionalProfile) => ProfessionalProfile = (profile) => profile,
) {
  const api = new StudioApiClient('http://127.0.0.1:8000');
  let currentProfile = adjustProfile(makeSeedProfile());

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

  const similarSpy = vi
    .spyOn(api, 'findSimilarEntries')
    .mockImplementation(async (section) => ({ section, matches: [] }));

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
      const arr = currentProfile[section] as unknown as Record<
        string,
        unknown
      >[];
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
      const arr = currentProfile[section] as unknown as Record<
        string,
        unknown
      >[];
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
        applications: [],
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
    detail: 'The website update started. It takes a few minutes.',
  });

  return {
    api,
    updateCoreSpy,
    createSpy,
    similarSpy,
    updateSpy,
    deleteSpy,
    delDocSpy,
    deploySpy,
  };
}

describe('CareerDatabaseView', () => {
  it('opens the GitHub and LinkedIn exports from the External Profiles group', async () => {
    const { api } = setupDatabaseMockApi();
    const statusSpy = vi
      .spyOn(api, 'fetchGitHubStatus')
      .mockResolvedValue({ username: '', username_source: '', can_publish: false });
    render(<CareerDatabaseView api={api} githubDeployConfigured={false} onOpenStudio={vi.fn()} />);
    await screen.findByTestId('profile-core-readonly');

    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    expect(await screen.findByTestId('github-sync-view')).toBeInTheDocument();
    expect(await screen.findByText(/No GitHub account is set/)).toBeInTheDocument();
    expect(statusSpy).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'GitHub' })).toHaveClass('bg-accent');

    fireEvent.click(screen.getByRole('button', { name: 'LinkedIn' }));
    expect(await screen.findByTestId('linkedin-export-view')).toBeInTheDocument();
    expect(screen.queryByTestId('github-sync-view')).not.toBeInTheDocument();
  });

  it('folds the sections behind a button that names the current one in a narrow window', async () => {
    const { api } = setupDatabaseMockApi();
    render(<CareerDatabaseView api={api} githubDeployConfigured={false} onOpenStudio={vi.fn()} />);
    await screen.findByTestId('profile-core-readonly');
    const toggle = screen.getByRole('button', { name: /^Sections, now showing/ });
    const sections = screen.getByRole('navigation', { name: 'Database sections' });
    const content = screen.getByRole('main');
    expect(toggle).toHaveTextContent('Profile Core');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(sections.closest(`#${CSS.escape(toggle.getAttribute('aria-controls')!)}`)).toHaveClass(
      'hidden',
      'md:flex',
    );
    expect(content).not.toHaveClass('max-md:*:hidden');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(content).toHaveClass('max-md:*:hidden');

    // Choosing a section closes the menu and leaves focus on the button.
    fireEvent.click(within(sections).getByRole('button', { name: /Projects/ }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Projects');
    expect(toggle).toHaveFocus();
    expect(content).not.toHaveClass('max-md:*:hidden');
  });

  it('locks Profile Core by default, renders rich text & skill colors, and links new skills from Experiences', async () => {
    const user = userEvent.setup();
    const { api, updateCoreSpy, createSpy, updateSpy } = setupDatabaseMockApi();
    const onOpenStudio = vi.fn();
    const onProfileSynced = vi.fn();

    render(
      <CareerDatabaseView
        api={api}
        githubDeployConfigured={true}
        onOpenStudio={onOpenStudio}
        onProfileSynced={onProfileSynced}
      />,
    );

    // 1. Profile Core starts locked, renders *bold* and **italic**, unlocks on Edit, Cancel re-locks, Save re-locks
    const readOnlyCore = await screen.findByTestId('profile-core-readonly');
    expect(screen.getByTestId('career-database-title')).toHaveClass('cursor-text', 'select-text');
    expect(readOnlyCore.querySelector('strong')?.textContent).toBe('Systems');
    expect(readOnlyCore.querySelector('em')?.textContent).toBe('Quantitative');

    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    await screen.findByTestId('profile-core-editable');
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await screen.findByTestId('profile-core-readonly');

    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    const nameInput = await screen.findByLabelText(/Full Name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Ada Byron');
    await user.click(screen.getByRole('button', { name: 'fr' }));
    await user.click(screen.getByRole('button', { name: /Save Core Profile/i }));
    await expectSaved('Updated your Profile Core in your Career Database.');
    await screen.findByTestId('profile-core-readonly');
    expect(updateCoreSpy).toHaveBeenCalledTimes(1);

    // 2. Experiences: formatted bold/italic, linked skills, website settings on request,
    //    and nested "+ New Skill" inside Edit modal auto-linking the newly created skill
    await user.click(screen.getByRole('button', { name: /Experiences/i }));
    const expCard = (await screen.findByText('Software Engineer')).closest(
      'article',
    )!;
    expect(expCard.querySelector('strong')?.textContent).toBe('low-latency');
    expect(expCard.querySelector('em')?.textContent).toBe('REST');
    expect(within(expCard).getByText('Python')).toBeInTheDocument();
    expect(within(expCard).getByText('Communication')).toBeInTheDocument();
    expect(
      within(expCard).queryByText('Website Visibility'),
    ).not.toBeInTheDocument();
    await user.click(within(expCard).getByRole('button', { name: 'Details' }));
    expect(within(expCard).getByText('Website Visibility')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Edit Software Engineer/i }),
    );
    await screen.findByTestId('section-item-modal');
    await user.click(screen.getByRole('button', { name: /Add bullet/i }));
    await user.click(
      screen.getByLabelText(/Remove Detailed Bullets bullet 2/i),
    );
    await user.click(screen.getByRole('button', { name: /New Skill/i }));
    const modals = screen.getAllByTestId('section-item-modal');
    expect(modals).toHaveLength(2);
    const skillModal = modals[1];
    await user.type(within(skillModal).getByLabelText(/Skill Name/i), 'Rust');
    fillRequired(skillModal);
    await user.click(
      within(skillModal).getByRole('button', { name: /Create Entry/i }),
    );
    await waitFor(() => {
      expect(screen.getAllByTestId('section-item-modal')).toHaveLength(1);
    });
    expect(createSpy).toHaveBeenCalledWith('skills', expect.any(Object));
    await user.click(
      screen.getByRole('button', { name: /Portfolio Website/i }),
    );
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await expectSaved(/Updated an entry in Experiences/);
    expect(updateSpy).toHaveBeenCalledWith(
      'experiences',
      'exp-1',
      expect.objectContaining({
        techStackRefs: ['skill-py', 'skill-comm', 'new-skills'],
      }),
    );
  });

  it('supports Language presets, Focus Area icon picker, Skills unlinking, remaining modals, archives, and deploy', async () => {
    const user = userEvent.setup();
    const { api, createSpy, deleteSpy, delDocSpy, deploySpy } =
      setupDatabaseMockApi();
    const onOpenStudio = vi.fn();

    render(
      <CareerDatabaseView
        api={api}
        section="languages"
        githubDeployConfigured={true}
        onOpenStudio={onOpenStudio}
      />,
    );

    // 1. Languages: Native toggle disables dropdowns; unchecking lets user choose Framework -> Proficiency
    await screen.findByText('French');
    await user.click(screen.getByRole('button', { name: /Add Language/i }));
    const langModal = await screen.findByTestId('section-item-modal');
    await user.type(within(langModal).getByLabelText(/^Language/i), 'Japanese');
    const nativeBox = within(langModal).getByLabelText(/Native/i);
    await user.click(nativeBox);
    expect(
      within(langModal).getByLabelText(/Framework \/ Standard/i),
    ).toBeDisabled();
    expect(
      within(langModal).getByLabelText(/Proficiency Level/i),
    ).toBeDisabled();
    await user.click(nativeBox);
    chooseOption(within(langModal).getByLabelText(/Framework \/ Standard/i), 'JLPT (Japanese)');
    chooseOption(
      within(langModal).getByLabelText(/Proficiency Level/i),
      'Upper Intermediate – JLPT N2',
    );
    fillRequired(langModal);
    await user.click(
      within(langModal).getByRole('button', { name: /Create Entry/i }),
    );
    await expectSaved(/new entry (to|in) Languages/i);
    expect(createSpy).toHaveBeenCalledWith(
      'languages',
      expect.objectContaining({
        frameworkOrStandard: 'JLPT',
        level: expect.objectContaining({
          en: 'Upper Intermediate – JLPT N2',
        }),
      }),
    );

    // 2. Focus Areas: Lucide icon displayed on card + searchable LucideIconPicker in modal
    await user.click(screen.getByRole('button', { name: /^Focus Areas/i }));
    expect(
      screen.getByRole('article', { name: 'Embedded Systems' }).querySelector('.lucide-cpu'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Add Focus Area/i }));
    const faModal = await screen.findByTestId('section-item-modal');
    await user.type(
      within(faModal).getByLabelText(/Search Lucide icons/i),
      'brain',
    );
    await user.click(within(faModal).getByRole('option', { name: 'brain' }));
    fillRequired(faModal);
    await user.click(
      within(faModal).getByRole('button', { name: /Create Entry/i }),
    );
    await expectSaved(/new entry (to|in) Focus Areas/i);
    expect(createSpy).toHaveBeenCalledWith(
      'focusAreas',
      expect.objectContaining({ icon: 'brain' }),
    );

    // 3. Achievements: DateListEditor + create
    await user.click(screen.getByRole('button', { name: /^Achievements/i }));
    await user.click(screen.getByRole('button', { name: /Add Achievement/i }));
    const issued = screen.getByRole('textbox', { name: /Dates Issued/i });
    await user.click(screen.getByRole('button', { name: /Create Entry/i }));
    expect(issued).toHaveAccessibleDescription(/^Add the month it was issued/);
    await user.type(issued, '2026-12{Enter}');
    expect(issued).toHaveValue('');
    // The same one again changes nothing, and leaving the field adds a month too.
    await user.type(issued, '12/2026{Enter}2025-06');
    await user.tab();
    await user.tab();
    await user.click(screen.getByRole('button', { name: /Remove date 2025-06/i }));
    fillRequired(screen.getByTestId('section-item-modal'));
    await user.click(screen.getByRole('button', { name: /Create Entry/i }));
    await expectSaved(/new entry (to|in) Achievements/i);

    // 4. Verify remaining sections render Add modals cleanly
    for (const label of ['Projects', 'Education', 'Volunteering', 'Interests']) {
      await user.click(
        screen.getByRole('button', { name: new RegExp(`^${label}`) }),
      );
      await user.click(screen.getByRole('button', { name: /^Add /i }));
      await screen.findByTestId('section-item-modal');
      await user.click(screen.getByRole('button', { name: /Close dialog/i }));
    }

    // 5. Skills: NO standalone Add Skill button, Hard/Soft colors, Edit & Delete unlinking
    await user.click(screen.getByRole('button', { name: /^Skills/i }));
    expect(
      screen.queryByRole('button', { name: /^Add Skill$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Add skills via Experiences or Projects/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Hard Skill')).toBeInTheDocument();
    expect(screen.getByText('Soft Skill')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Search Skills/i), 'Python');
    await user.click(screen.getByRole('button', { name: 'Details' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      /“Python” \(Hard Skill\) is deleted .* It is also unlinked from 2 entries\./,
    );
    await user.click(screen.getByRole('button', { name: 'Delete Skill' }));
    await expectSaved(/Deleted an entry from Skills\. Unlinked it from 2 experiences and projects\./);
    expect(deleteSpy).toHaveBeenCalledWith('skills', 'skill-py');

    // 6. Saved Documents Archive + Deploy + Open Studio
    await user.click(screen.getByRole('button', { name: /Saved Documents/i }));
    await screen.findByText('Quant Analyst');
    await user.click(
      screen.getByRole('button', { name: /Delete Quant Analyst/i }),
    );
    await user.click(screen.getByRole('button', { name: 'Delete Resume' }));
    await waitFor(() => {
      expect(delDocSpy).toHaveBeenCalledWith('resumes', 'res-1');
    });
    expect(await screen.findByText('Deleted the saved resume.')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Deploy pllima\.com/i }),
    );
    await screen.findByText(/^The website update started/);
    expect(deploySpy).toHaveBeenCalledTimes(1);

    deploySpy.mockResolvedValue({ triggered: false, detail: 'Website updates are not set up.' });
    await user.click(screen.getByRole('button', { name: /Deploy pllima\.com/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Website updates are not set up.');
    expect(screen.queryByText(/^The website update started/)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Open Document Studio/i }),
    );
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
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={() => {}}
      />,
    );

    await screen.findByText(/MongoDB connection refused/i);
    await user.click(screen.getByRole('button', { name: /Refresh/i }));
    await screen.findByText('Chess');

    await user.click(screen.getByRole('button', { name: /Add Interest/i }));
    fillRequired(screen.getByTestId('section-item-modal'));
    await user.click(screen.getByRole('button', { name: /Create Entry/i }));
    await screen.findByText(/Invalid YearMonth/i);
  });

  it('offers rebuilds, LinkedIn and GitHub after manual adds, edits and deletions', async () => {
    const user = userEvent.setup();
    const { api, deleteSpy } = setupDatabaseMockApi();
    const onOpenStudio = vi.fn();
    const onRequestBaselineRebuild = vi.fn();
    const button = (name: RegExp) => within(savedNotice()).queryByRole('button', { name });

    render(
      <CareerDatabaseView
        api={api}
        section="focusAreas"
        githubDeployConfigured={true}
        onOpenStudio={onOpenStudio}
        onRequestBaselineRebuild={onRequestBaselineRebuild}
      />,
    );

    // 1. Focus areas are website-only for documents but shape the LinkedIn headline.
    await screen.findByText('Embedded Systems');
    await user.click(screen.getByRole('button', { name: /Add Focus Area/i }));
    const faModal = await screen.findByTestId('section-item-modal');
    fillRequired(faModal);
    await user.click(within(faModal).getByRole('button', { name: /Create Entry/i }));
    await expectSaved('Saved a new entry to Focus Areas in your Career Database.');
    expect(button(/Recreate/)).not.toBeInTheDocument();
    expect(button(/Open GitHub section/)).not.toBeInTheDocument();
    expect(button(/Open LinkedIn export/)).toBeInTheDocument();
    expect(savedNotice()).not.toHaveTextContent('can be recreated');

    // 2. Volunteering affects the Master CV only; the reason is said once for every change.
    await user.click(screen.getByRole('button', { name: /^Volunteering/i }));
    await user.click(screen.getByRole('button', { name: /Add Volunteering/i }));
    const volModal = await screen.findByTestId('section-item-modal');
    fillRequired(volModal);
    await user.click(within(volModal).getByRole('button', { name: /Create Entry/i }));
    await expectSaved('Saved 2 changes to your Career Database:');
    expect(savedNotice()).toHaveTextContent(
      'Your Master CV can be recreated with these changes; the one-page Generalist Online Resume leaves them out.',
    );
    expect(button(/Recreate Generalist Resume/)).not.toBeInTheDocument();
    await user.click(button(/Recreate Master CV/)!);
    expect(onRequestBaselineRebuild).toHaveBeenCalledWith('master_cv');
    // Asked for once; the notice stays for the other steps.
    expect(button(/Recreate Master CV/)).not.toBeInTheDocument();

    // 3. An edited experience affects both documents again.
    await user.click(screen.getByRole('button', { name: /^Experiences/i }));
    await user.click(screen.getByRole('button', { name: /Edit Software Engineer/i }));
    const expModal = await screen.findByTestId('section-item-modal');
    await user.click(within(expModal).getByRole('button', { name: /Save Changes/i }));
    await expectSaved('Saved 3 changes to your Career Database:');
    expect(savedNotice()).toHaveTextContent(
      'Your Generalist Online Resume and Master CV can be recreated with these changes.',
    );
    expect(button(/Recreate Master CV/)).toBeInTheDocument();
    await user.click(button(/Recreate Generalist Resume/)!);
    expect(onRequestBaselineRebuild).toHaveBeenCalledWith('generalist_online_resume');

    // 4. A deleted project offers every step, LinkedIn's reminder and GitHub.
    await user.click(screen.getByRole('button', { name: /Dismiss saved changes/i }));
    expect(screen.queryByTestId('baseline-rebuild-prompt')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Projects/i }));
    await user.click(screen.getByRole('button', { name: 'Details' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete Project' }));
    await expectSaved('Deleted an entry from Projects in your Career Database.');
    expect(deleteSpy).toHaveBeenCalledWith('projects', 'proj-1');
    expect(savedNotice()).toHaveTextContent(
      'LinkedIn keeps deleted entries until you remove them there.',
    );
    expect(button(/Recreate Generalist Resume/)).toBeInTheDocument();
    expect(button(/Recreate Master CV/)).toBeInTheDocument();
    expect(button(/View in Career Database/)).not.toBeInTheDocument();

    // 5. The open view's button goes away; the notice stays for the next step.
    await user.click(button(/Open LinkedIn export/)!);
    expect(await screen.findByTestId('linkedin-export-view')).toBeInTheDocument();
    expect(button(/Open LinkedIn export/)).not.toBeInTheDocument();
    await user.click(button(/Open GitHub section/)!);
    expect(button(/Open GitHub section/)).not.toBeInTheDocument();
    expect(button(/Open LinkedIn export/)).toBeInTheDocument();
  });

  it('asks for a rebuild through the Studio when no rebuild handler is given', async () => {
    const user = userEvent.setup();
    const { api } = setupDatabaseMockApi();
    const onOpenStudio = vi.fn();
    render(
      <CareerDatabaseView
        api={api}
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={onOpenStudio}
      />,
    );
    await user.click(await screen.findByRole('button', { name: /Add Interest/i }));
    const modal = await screen.findByTestId('section-item-modal');
    fillRequired(modal);
    await user.click(within(modal).getByRole('button', { name: /Create Entry/i }));
    await expectSaved('Saved a new entry to Interests in your Career Database.');
    // Interests are not on LinkedIn.
    expect(within(savedNotice()).queryByRole('button', { name: /LinkedIn/ })).not.toBeInTheDocument();
    await user.click(within(savedNotice()).getByRole('button', { name: /Recreate Master CV/ }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
  });
});

describe('deleting an entry', () => {
  const openDialogOf = async (title: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    const button = within(screen.getByRole('article', { name: title })).getByRole('button', {
      name: 'Delete',
    });
    button.focus();
    fireEvent.click(button);
    return { button, dialog: within(screen.getByRole('alertdialog')) };
  };

  it('asks first, and gives the focus back when nothing is deleted', async () => {
    const { api, deleteSpy } = setupDatabaseMockApi();
    render(
      <CareerDatabaseView
        api={api}
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={vi.fn()}
      />,
    );
    const { button, dialog } = await openDialogOf('Chess');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('goes on at the list once the entry is gone, and says in the dialog why it is not', async () => {
    const { api, deleteSpy } = setupDatabaseMockApi();
    deleteSpy.mockRejectedValueOnce(new Error('The database did not answer.'));
    render(
      <CareerDatabaseView
        api={api}
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={vi.fn()}
      />,
    );
    const { dialog } = await openDialogOf('Chess');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete Interest' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('The database did not answer.');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete Interest' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    // The focus moves a moment after the dialog is gone.
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /^Interests \(/ })).toHaveFocus(),
    );
  });
});

describe('CareerDatabaseView website project cap', () => {
  it('asks which shown project to hide before showing one more on the website', async () => {
    const user = userEvent.setup();
    const { api, createSpy, updateSpy } = setupDatabaseMockApi((profile) => ({
      ...profile,
      metadata: { ...profile.metadata, websiteMaxProjects: 1 },
      projects: [
        ...profile.projects,
        {
          ...profile.projects[0],
          _id: 'proj-2',
          timeline: { startDate: '2024-02', endDate: '2025-03' },
          metadata: { showOnWebsite: false, priorityScore: 1 },
          name: { en: 'Hidden Sketch' },
        },
      ],
    }));
    render(
      <CareerDatabaseView
        api={api}
        section="projects"
        githubDeployConfigured={false}
        onOpenStudio={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
      />,
    );
    await screen.findByText('Corrosion Risk Model');
    expect(screen.getByTestId('website-project-usage')).toHaveTextContent('On website: 1 / 1');

    // 1. A new project is shown by default: ask which shown project to hide.
    await user.click(screen.getByRole('button', { name: /Add Project/i }));
    const modal = await screen.findByTestId('section-item-modal');
    fillRequired(modal);
    await user.click(within(modal).getByRole('button', { name: /Create Entry/i }));
    let dialog = await screen.findByTestId('website-slot-dialog');
    expect(dialog).toHaveTextContent('The website shows up to 1 project');
    expect(createSpy).not.toHaveBeenCalled();
    const hide = within(dialog).getByRole('button', { name: 'Hide & save' });
    expect(hide).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('website-slot-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('section-item-modal')).toBeInTheDocument();

    fillRequired(modal);
    await user.click(within(modal).getByRole('button', { name: /Create Entry/i }));
    dialog = await screen.findByTestId('website-slot-dialog');
    const choice = within(dialog).getByRole('checkbox', { name: /Corrosion Risk Model/ });
    expect(choice.closest('label')).toHaveTextContent('2026');
    await user.click(choice);
    await user.click(choice);
    await user.click(choice);
    await user.click(within(dialog).getByRole('button', { name: 'Hide & save' }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy).toHaveBeenCalledWith(
      'projects',
      expect.objectContaining({ metadata: expect.objectContaining({ showOnWebsite: true }) }),
      { hideOnWebsite: ['proj-1'] },
    );
    await expectSaved(/new entry to Projects in your Career Database\. Hidden from the website: Corrosion Risk Model\./);

    // 2. Switching a hidden project on asks too; Escape closes only the question.
    await user.click(screen.getByRole('button', { name: /Edit Hidden Sketch/i }));
    const editModal = await screen.findByTestId('section-item-modal');
    await user.click(within(editModal).getByRole('button', { name: /Portfolio Website/i }));
    await user.click(within(editModal).getByRole('checkbox', { name: /Show on website/i }));
    await user.click(within(editModal).getByRole('button', { name: /Save Changes/i }));
    dialog = await screen.findByTestId('website-slot-dialog');
    // The mock did not hide the first project, so two must go now.
    expect(dialog).toHaveTextContent('choose 2 projects to hide');
    await user.click(within(dialog).getByRole('checkbox', { name: /Corrosion Risk Model/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /^Test/ }));
    expect(within(dialog).getByRole('button', { name: 'Hide 2 & save' })).toBeEnabled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('website-slot-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('section-item-modal')).toBeInTheDocument();

    await user.click(within(editModal).getByRole('button', { name: /Save Changes/i }));
    dialog = await screen.findByTestId('website-slot-dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Save without showing it' }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith(
      'projects',
      'proj-2',
      expect.objectContaining({ metadata: expect.objectContaining({ showOnWebsite: false }) }),
      { hideOnWebsite: [] },
    );
  });
});

describe('CareerDatabaseView duplicate entries', () => {
  const CHESS_MATCH = { item_id: 'int-1', label: 'Chess', score: 0.9, identical: false };

  it('offers to update a similar entry, explains an identical one, or adds a new one anyway', async () => {
    const user = userEvent.setup();
    const { api, createSpy, similarSpy, updateSpy } = setupDatabaseMockApi();
    render(
      <CareerDatabaseView
        api={api}
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
      />,
    );
    await screen.findByText('Chess');
    const addInterest = async () => {
      await user.click(screen.getByRole('button', { name: /Add Interest/i }));
      const modal = await screen.findByTestId('section-item-modal');
      fillRequired(modal);
      await user.click(within(modal).getByRole('button', { name: /Create Entry/i }));
      return screen.findByTestId('duplicate-entry-dialog');
    };

    // 1. Identical: nothing is saved; the stored entry can be opened.
    similarSpy.mockResolvedValueOnce({
      section: 'interests',
      matches: [{ ...CHESS_MATCH, score: 1, identical: true }],
    });
    let dialog = await addInterest();
    expect(dialog).toHaveTextContent('nothing was saved');
    expect(similarSpy).toHaveBeenCalledWith('interests', expect.any(Object));
    await user.click(within(dialog).getByRole('button', { name: 'Open existing entry' }));
    let modal = await screen.findByTestId('section-item-modal');
    expect(within(modal).getByRole('button', { name: /Save Changes/i })).toBeInTheDocument();
    await user.click(within(modal).getByRole('button', { name: /Cancel/i }));

    // 2. Similar, cancelled: the form stays open and nothing is saved.
    similarSpy.mockResolvedValueOnce({ section: 'interests', matches: [CHESS_MATCH] });
    dialog = await addInterest();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('duplicate-entry-dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create Entry/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Cancel/i }));

    // 3. Similar, "Add as new": saved without asking again.
    similarSpy.mockResolvedValueOnce({ section: 'interests', matches: [CHESS_MATCH] });
    dialog = await addInterest();
    await user.click(within(dialog).getByRole('button', { name: 'Add as new' }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(similarSpy).toHaveBeenCalledTimes(3);

    // 4. Similar, "Review & update it": the stored entry opens with the new
    // values merged in, keeping its own display settings, and saves as an update.
    similarSpy.mockResolvedValueOnce({ section: 'interests', matches: [CHESS_MATCH] });
    dialog = await addInterest();
    await user.click(within(dialog).getByRole('button', { name: 'Review & update it' }));
    expect(
      await screen.findByText('Review “Chess” with your new details merged in, then save it.'),
    ).toBeInTheDocument();
    modal = await screen.findByTestId('section-item-modal');
    await user.click(within(modal).getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith(
      'interests',
      'int-1',
      expect.objectContaining({
        title: expect.objectContaining({ en: 'Test' }),
        metadata: expect.objectContaining({ displayOrder: 1, showOnWebsite: true }),
      }),
    );
    // Edits are never checked for duplicates.
    expect(similarSpy).toHaveBeenCalledTimes(4);
    expect(createSpy).toHaveBeenCalledTimes(1);
  });
});

describe('CareerDatabaseView after the app ended in a form', () => {
  const show = (api: StudioApiClient) =>
    render(
      <CareerDatabaseView
        api={api}
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={vi.fn()}
      />,
    );
  const title = () =>
    within(screen.getByTestId('section-item-modal')).getByRole('textbox', {
      name: /^Interest Title/,
    });

  it('opens a changed entry again, and forgets the changes once they are saved', async () => {
    const user = userEvent.setup();
    const { api, updateSpy } = setupDatabaseMockApi();
    const first = show(api);
    await user.click(await screen.findByRole('button', { name: 'Edit Chess' }));
    await user.type(title(), ' and Go');
    first.unmount();

    show(api);
    expect(await screen.findByText(/^Your changes from last time are back/)).toBeInTheDocument();
    expect(title()).toHaveValue('Chess and Go');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy.mock.calls[0]).toEqual([
      'interests',
      'int-1',
      expect.objectContaining({ title: expect.objectContaining({ en: 'Chess and Go' }) }),
    ]);
    await waitFor(() => expect(keptDraftOf(ENTRY_DRAFT_KEY)).toBeNull());
  });

  it('opens a new entry again, until it is dropped', async () => {
    const user = userEvent.setup();
    const { api } = setupDatabaseMockApi();
    const first = show(api);
    await user.click(await screen.findByRole('button', { name: 'Add Interest' }));
    await user.type(title(), 'Go');
    first.unmount();

    show(api);
    expect(await screen.findByRole('button', { name: 'Create Entry' })).toBeInTheDocument();
    expect(title()).toHaveValue('Go');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(keptDraftOf(ENTRY_DRAFT_KEY)).toBeNull();
  });

  it.each([
    ['an entry that was deleted', { kind: 'interests', id: 'gone', draft: { icon: 'x' } }],
    ['a section that does not exist', { kind: 'pets', id: '', draft: { icon: 'x' } }],
  ])('says that the changes to %s are gone', async (_what, kept) => {
    window.localStorage.setItem(ENTRY_DRAFT_KEY, JSON.stringify(kept));
    show(setupDatabaseMockApi().api);
    expect(await screen.findByText(/^The entry you were changing no longer exists/)).toHaveRole(
      'status',
    );
    expect(screen.queryByTestId('section-item-modal')).not.toBeInTheDocument();
    expect(keptDraftOf(ENTRY_DRAFT_KEY)).toBeNull();
  });
});

describe('CareerDatabaseView section browsing', () => {
  function makeProjects(count: number): ProfessionalProfile['projects'] {
    return Array.from({ length: count }, (_, index) => ({
      _id: `proj-${index + 1}`,
      url: '',
      timeline: { startDate: `20${10 + (index % 10)}-01`, endDate: index === 0 ? null : '2025-01' },
      metadata: { showOnWebsite: index % 2 === 0, priorityScore: index + 1 },
      name: { en: `Project ${String(index + 1).padStart(2, '0')}` },
      briefDescription: {},
      detailedDescription: {},
      techStackRefs: index === 3 ? ['skill-py'] : index === 6 ? ['skill-comm'] : [],
    }));
  }

  it('says that a section has nothing yet, instead of that nothing matches', async () => {
    const user = userEvent.setup();
    const { api } = setupDatabaseMockApi((profile) => ({ ...profile, interests: [] }));
    render(
      <CareerDatabaseView
        api={api}
        section="interests"
        githubDeployConfigured={false}
        onOpenStudio={() => {}}
      />,
    );
    expect(await screen.findByText('Nothing in Interests yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Projects/ }));
    await user.type(screen.getByRole('searchbox', { name: 'Search Projects' }), 'nowhere');
    expect(screen.getByText('No matching entries in Projects.')).toBeInTheDocument();
  });

  it('filters, sorts and paginates a section list, keeping the state per section', async () => {
    const user = userEvent.setup();
    const profile = { ...makeSeedProfile(), projects: makeProjects(15) };
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchProfile').mockResolvedValue({
      profile,
      counts: countsFromProfile(profile),
    });

    render(
      <CareerDatabaseView
        api={api}
        section="projects"
        githubDeployConfigured={false}
        onOpenStudio={() => {}}
      />,
    );

    const bar = await screen.findByTestId('browse-bar');
    expect(within(bar).getByText('Showing 15 of 15 projects')).toBeInTheDocument();
    // Default order: highest priority first, 24 cards per page.
    const titles = () =>
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(titles()[0]).toBe('Project 15');
    expect(titles()).toHaveLength(15);
    const nav = screen.getByRole('navigation', { name: 'Projects pages' });
    chooseOption(within(nav).getByLabelText('Per page'), '12');
    expect(titles()).toHaveLength(12);
    expect(within(nav).getByText('1–12 of 15 projects')).toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'Page 2' }));
    expect(titles()).toEqual(['Project 03', 'Project 02', 'Project 01']);

    // Changing the sort applies its natural direction and goes back to page 1.
    chooseOption(screen.getByLabelText('Sort by'), 'Name');
    expect(titles()[0]).toBe('Project 01');
    await user.click(screen.getByRole('button', { name: /Sort ascending/i }));
    expect(titles()[0]).toBe('Project 15');

    chooseOption(within(bar).getByLabelText('Website'), 'Hidden from website');
    expect(within(bar).getByText('Showing 7 of 15 projects')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Projects pages' })).not.toBeInTheDocument();
    chooseOption(within(bar).getByLabelText('Linked skill'), 'Python');
    expect(titles()).toEqual(['Project 04']);
    chooseOption(within(bar).getByLabelText('Status'), 'Ongoing');
    expect(screen.getByText(/No matching entries in Projects/)).toBeInTheDocument();

    // Filters are kept per section while browsing elsewhere.
    await user.click(screen.getByRole('button', { name: /^Interests/ }));
    expect(screen.queryByTestId('browse-bar')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Projects/ }));
    expect(
      within(screen.getByTestId('browse-bar')).getByText('Showing 0 of 15 projects'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Clear filters/i }));
    expect(screen.getByText('Showing 15 of 15 projects')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Clear filters/i })).not.toBeInTheDocument();
    expect(titles()[0]).toBe('Project 15');

    // Searching narrows the list before the filters and resets the page.
    await user.type(screen.getByRole('searchbox', { name: 'Search Projects' }), 'Project 1');
    expect(screen.getByText('Showing 6 of 15 projects')).toBeInTheDocument();
  });
});
