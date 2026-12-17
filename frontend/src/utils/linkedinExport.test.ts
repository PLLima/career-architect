import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  LINKEDIN_LIMITS,
  buildAnnouncementPost,
  buildLinkedInGroups,
  linkedInDates,
  linkedInDescription,
  linkedInProficiency,
  monthYear,
  postSources,
  toHashtag,
} from './linkedinExport';

const fieldsOf = (profile: ProfessionalProfile, group: string, blockIndex = 0) => {
  const found = buildLinkedInGroups(profile, 'en').find((entry) => entry.key === group);
  return Object.fromEntries(
    (found?.blocks[blockIndex].fields ?? []).map((field) => [field.key, field]),
  );
};

describe('linkedinExport formatting', () => {
  it('formats months and date ranges for LinkedIn’s pickers', () => {
    expect(monthYear('2024-01', 'en')).toBe('Jan 2024');
    expect(monthYear('2024-03', 'fr')).toMatch(/mars 2024/);
    expect(monthYear('2024', 'en')).toBe('2024');
    expect(monthYear('', 'en')).toBe('');
    expect(monthYear(null, 'en')).toBe('');
    expect(linkedInDates({ startDate: '2024-01', endDate: null }, 'pt-br')).toMatch(/2024 – Atual$/);
    expect(linkedInDates({ startDate: '2023-09', endDate: '2024-06' }, 'en')).toBe(
      'Sep 2023 – Jun 2024',
    );
    expect(linkedInDates({ startDate: '', endDate: null }, 'en')).toBe('');
    expect(linkedInDates(undefined, 'en')).toBe('');
  });

  it('writes plain descriptions with bullets and a skills line', () => {
    expect(linkedInDescription('Built *it*.', ['One **two**', 'Three'], ['Python', 'Rust'], 'en')).toBe(
      'Built it.\n\n• One two\n• Three\n\nSkills: Python · Rust',
    );
    expect(linkedInDescription('', [], ['Python'], 'fr')).toBe('Compétences\u00a0: Python');
    expect(linkedInDescription(' ', [], [], 'pt-br')).toBe('');
  });

  it('maps stored levels to LinkedIn proficiency options', () => {
    expect(linkedInProficiency('Native')).toBe('Native or bilingual proficiency');
    expect(linkedInProficiency('Langue maternelle')).toBe('Native or bilingual proficiency');
    expect(linkedInProficiency('C1 (Advanced)')).toBe('Full professional proficiency');
    expect(linkedInProficiency('Fluente')).toBe('Full professional proficiency');
    expect(linkedInProficiency('B2')).toBe('Professional working proficiency');
    expect(linkedInProficiency('B1')).toBe('Limited working proficiency');
    expect(linkedInProficiency('A2')).toBe('Elementary proficiency');
    expect(linkedInProficiency('Good')).toBe('');
  });

  it('turns skill names into hashtags', () => {
    expect(toHashtag('C++')).toBe('#Cpp');
    expect(toHashtag('C#')).toBe('#CSharp');
    expect(toHashtag('machine learning')).toBe('#MachineLearning');
    expect(toHashtag('Node.js')).toBe('#NodeJs');
    expect(toHashtag('Análise')).toBe('#Analise');
    expect(toHashtag('!!!')).toBe('');
  });
});

describe('buildLinkedInGroups', () => {
  it('builds every LinkedIn section from the profile', () => {
    const groups = buildLinkedInGroups(EXPORT_PROFILE, 'en');
    expect(groups.map((group) => group.label)).toEqual([
      'Headline & About',
      'Experience',
      'Education',
      'Projects',
      'Volunteering',
      'Honors & Awards',
      'Skills',
      'Languages',
    ]);

    const intro = fieldsOf(EXPORT_PROFILE, 'intro');
    expect(intro.headline).toMatchObject({
      text: 'Analytical engine programmer',
      limit: LINKEDIN_LIMITS.headline,
    });
    expect(intro.about.text).toBe('First paragraph with impact.\n\nSecond one.');

    const job = fieldsOf(EXPORT_PROFILE, 'experiences');
    expect(job.title).toMatchObject({ text: 'Engineer', limit: 100 });
    expect(job.company.text).toBe('Acme');
    expect(job.location.text).toBe('London');
    expect(job.dates).toMatchObject({ text: 'Jan 2024 – Present', info: true });
    expect(job.description.text).toBe(
      'Builds the engine.\n\n• Cut run time by 40%.\n• Led 3 people.\n\nSkills: Python',
    );
    // An experience with neither title nor company still exports its dates only, so it is dropped.
    expect(groups[1].blocks.map((block) => block.title)).toEqual(['Engineer', 'Tutor']);

    const school = fieldsOf(EXPORT_PROFILE, 'education');
    expect(school.school.text).toBe('University of London');
    expect(school.description).toMatchObject({
      text: 'Analysis track.\n\n• First-class honours\n• Thesis on series',
      limit: LINKEDIN_LIMITS.educationDescription,
    });

    const project = fieldsOf(EXPORT_PROFILE, 'projects');
    expect(project.name.text).toBe('Engine (v2)');
    expect(project.link.text).toBe('https://github.com/ada/engine');

    const volunteering = fieldsOf(EXPORT_PROFILE, 'volunteering');
    expect(volunteering.organization.text).toBe('Code Club');
    expect(volunteering.description.text).toBe('Teaches kids.');

    const awards = groups.find((group) => group.key === 'achievements');
    expect(awards?.blocks.map((block) => block.title)).toEqual(['1st place', 'Scholar']);
    const prize = fieldsOf(EXPORT_PROFILE, 'achievements');
    expect(prize.issuer.text).toBe('Paris Hackathon');
    expect(prize.date).toMatchObject({ text: 'May 2025', info: true });
    expect(prize.description.text).toBe('1st place · Paris Hackathon · Hackathon');
    const scholar = fieldsOf(EXPORT_PROFILE, 'achievements', 1);
    expect(scholar.issuer.text).toBe('Foundation');
    expect(scholar.date).toBeUndefined();

    const skills = groups.find((group) => group.key === 'skills')?.blocks[0];
    expect(skills?.title).toBe('2 skills');
    expect(skills?.fields[0]).toMatchObject({ text: 'Python\nLeadership', limit: undefined });

    const languages = groups.find((group) => group.key === 'languages');
    expect(languages?.blocks.map((block) => block.fields.map((f) => f.text))).toEqual([
      ['English', 'Native or bilingual proficiency'],
      ['French'],
    ]);
  });

  it('flags too many or too long skills and drops empty sections', () => {
    const skills = Array.from({ length: 101 }, (_, index) => ({
      _id: `s${index}`,
      category: 'hard_skill',
      subCategory: 'Tools',
      name: { en: index === 0 ? 'x'.repeat(110) : `Skill ${index}` },
      metadata: { displayOrder: index },
    }));
    const profile = {
      ...EXPORT_PROFILE,
      i18n_strings: { tagline: {}, about: {} },
      skills,
      experiences: [],
      education: undefined,
      projects: [],
      volunteering: [],
      achievements: [],
      languages: [],
    } as unknown as ProfessionalProfile;
    const groups = buildLinkedInGroups(profile, 'en');
    expect(groups.map((group) => group.key)).toEqual(['skills']);
    expect(groups[0].blocks[0].subtitle).toBe('LinkedIn lists up to 100; keep your strongest.');
    expect(groups[0].blocks[0].fields[0].limit).toBe(LINKEDIN_LIMITS.skill);
  });
});

describe('announcement posts', () => {
  it('lists the entries that can be announced', () => {
    expect(postSources(EXPORT_PROFILE, 'en').map((source) => `${source.section}:${source.label}`)).toEqual([
      'projects:Engine (v2)',
      'projects:Notes',
      'experiences:Engineer · Acme',
      'experiences:Tutor',
      'education:BSc Mathematics · University of London',
      'achievements:1st place · Paris Hackathon',
      'volunteering:Mentor · Code Club',
    ]);
  });

  it('drafts a localized post for each kind of entry', () => {
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'projects', id: 'p1' }, 'en')).toBe(
      'New project: Engine (v2)\n\nComputes Bernoulli numbers.\n\nhttps://github.com/ada/engine\n\n#Python',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'experiences', id: 'e1' }, 'fr')).toBe(
      'Nouveau poste\u00a0: Engineer chez Acme\n\nBuilds the engine.\n\n• Cut run time by 40%.\n• Led 3 people.\n\nhttps://acme.example\n\n#Python',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'experiences', id: 'e2' }, 'pt-br')).toBe(
      'Novo cargo: Tutor',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'education', id: 'ed1' }, 'pt-br')).toBe(
      'Nova etapa: BSc Mathematics, University of London\n\nAnalysis track.\n\n• First-class honours\n\nhttps://uni.example',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'achievements', id: 'a1' }, 'en')).toBe(
      'Recognition: 1st place — Paris Hackathon\n\nHackathon\n\nhttps://prize.example',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'achievements', id: 'a2' }, 'fr')).toBe(
      'Distinction\u00a0:',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'volunteering', id: 'v1' }, 'en')).toBe(
      'Volunteering: Mentor at Code Club\n\nTeaches kids.',
    );
    expect(buildAnnouncementPost(EXPORT_PROFILE, { section: 'projects', id: 'missing' }, 'en')).toBe('');
  });

  it('covers every opener in every language', () => {
    const openers = (['en', 'fr', 'pt-br'] as const).flatMap((locale) =>
      (
        [
          ['projects', 'p2'],
          ['experiences', 'e1'],
          ['education', 'ed1'],
          ['achievements', 'a1'],
          ['volunteering', 'v1'],
        ] as const
      ).map(([section, id]) => buildAnnouncementPost(EXPORT_PROFILE, { section, id }, locale).split('\n')[0]),
    );
    expect(openers).toEqual([
      'New project: Notes',
      'New role: Engineer at Acme',
      'New chapter: BSc Mathematics, University of London',
      'Recognition: 1st place — Paris Hackathon',
      'Volunteering: Mentor at Code Club',
      'Nouveau projet\u00a0: Notes',
      'Nouveau poste\u00a0: Engineer chez Acme',
      'Nouvelle étape\u00a0: BSc Mathematics, University of London',
      'Distinction\u00a0: 1st place — Paris Hackathon',
      'Bénévolat\u00a0: Mentor chez Code Club',
      'Novo projeto: Notes',
      'Novo cargo: Engineer em Acme',
      'Nova etapa: BSc Mathematics, University of London',
      'Reconhecimento: 1st place — Paris Hackathon',
      'Voluntariado: Mentor em Code Club',
    ]);
  });
});
