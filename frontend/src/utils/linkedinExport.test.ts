import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  buildLinkedInGroups,
  linkedInDates,
  linkedInProficiency,
  monthYear,
} from './linkedinExport';
import { LINKEDIN_LIMITS } from './linkedinStyle';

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
      text: 'Engineer @ Acme | Algorithms | Compilers',
      limit: LINKEDIN_LIMITS.headline,
    });
    expect(intro.about.text).toContain('First paragraph with impact.\n\nSecond one.');

    const job = fieldsOf(EXPORT_PROFILE, 'experiences');
    expect(job.title).toMatchObject({ text: 'Engineer', limit: 100 });
    expect(job.company.text).toBe('Acme');
    expect(job.location.text).toBe('London');
    expect(job.dates).toMatchObject({ text: 'Jan 2024 – Present', info: true });
    expect(job.description.text).toBe('– Cut run time by 40%.\n– Led 3 people.');
    expect(job.skills.pills).toEqual(['Python']);
    expect(groups[1].blocks[0].media[0]).toEqual({
      text: 'Link the organization’s website',
      url: 'https://acme.example',
    });
    // An experience with neither title nor company still exports its dates only, so it is dropped.
    expect(groups[1].blocks.map((block) => block.title)).toEqual(['Engineer', 'Tutor']);

    const school = fieldsOf(EXPORT_PROFILE, 'education');
    expect(school.school.text).toBe('University of London');
    expect(school.activities.text).toBe('First-class honours');
    expect(school.description).toMatchObject({
      text: '– Thesis on series',
      limit: LINKEDIN_LIMITS.educationDescription,
    });

    const project = fieldsOf(EXPORT_PROFILE, 'projects');
    expect(project.name.text).toBe('Engine (v2)');
    expect(project.description.text).toBe('Computes Bernoulli numbers.');
    expect(project.skills.pills).toEqual(['Python']);

    const volunteering = fieldsOf(EXPORT_PROFILE, 'volunteering');
    expect(volunteering.organization.text).toBe('Code Club');
    expect(volunteering.description.text).toBe('Teaches kids.');

    const awards = groups.find((group) => group.key === 'achievements');
    expect(awards?.blocks.map((block) => block.title)).toEqual(['1st place', 'Scholar']);
    const prize = fieldsOf(EXPORT_PROFILE, 'achievements');
    expect(prize.issuer.text).toBe('Paris Hackathon');
    expect(prize.date).toMatchObject({ text: 'May 2025', info: true });
    expect(prize.description.text).toBe('1st place, Paris Hackathon.');
    const scholar = fieldsOf(EXPORT_PROFILE, 'achievements', 1);
    expect(scholar.issuer.text).toBe('Foundation');
    expect(scholar.date).toBeUndefined();

    const skills = groups.find((group) => group.key === 'skills')?.blocks[0];
    expect(skills?.title).toBe('2 skills');
    expect(skills?.fields[0]).toMatchObject({
      text: 'Python\nLeadership',
      pills: ['Python', 'Leadership'],
      limit: undefined,
    });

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

  it('lists current entries first, then the latest to end', () => {
    const job = (id: string, startDate: string, endDate: string | null) => ({
      ...EXPORT_PROFILE.experiences[0],
      _id: id,
      title: { en: id },
      timeline: { startDate, endDate },
    });
    const profile = {
      ...EXPORT_PROFILE,
      experiences: [
        job('short', '2026-07', '2026-08'),
        job('old', '2020-01', '2021-01'),
        job('current', '2024-01', null),
      ],
    } as unknown as ProfessionalProfile;
    const blocks = buildLinkedInGroups(profile, 'en')[1].blocks;
    expect(blocks.map((block) => block.title)).toEqual(['current', 'short', 'old']);
    expect(blocks.map((block) => block.date)).toEqual(['2024-01', '2026-08', '2021-01']);
  });

  it('describes an award with what it was, without repeating itself', () => {
    const award = (overrides: object) =>
      ({
        ...EXPORT_PROFILE,
        achievements: [{ ...EXPORT_PROFILE.achievements[0], ...overrides }],
      }) as unknown as ProfessionalProfile;
    expect(
      fieldsOf(award({ event: { en: 'Game Jam' }, eventType: { en: 'Coding contest' } }), 'achievements')
        .description.text,
    ).toBe('1st place, Game Jam. Coding contest.');
    expect(
      fieldsOf(award({ event: {}, awardOrRole: {}, eventType: {} }), 'achievements').description,
    ).toBeUndefined();
  });
});
