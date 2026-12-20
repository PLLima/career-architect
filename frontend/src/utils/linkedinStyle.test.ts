import { describe, expect, it } from 'vitest';
import type { EducationItem, ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import { currentRole, shortInstitution } from './currentStudies';
import {
  LINKEDIN_LIMITS,
  assembleAbout,
  assembleStar,
  buildHeadline,
  educationDescription,
  entryDescription,
  plainText,
  storedAbout,
} from './linkedinStyle';

const withProfile = (overrides: object) =>
  ({ ...EXPORT_PROFILE, ...overrides }) as unknown as ProfessionalProfile;

const school = (items: string[], brief = '') =>
  ({ detailedDescription: { en: items }, briefDescription: { en: brief } }) as unknown as EducationItem;

describe('LinkedIn descriptions', () => {
  it('uses one dash per bullet and the brief only without bullets', () => {
    expect(entryDescription('Brief', ['Cut *40%*', '**Led** 3'])).toBe('– Cut 40%\n– Led 3');
    expect(entryDescription('A *brief*. ', [])).toBe('A brief.');
    expect(plainText('helped 6--7 people')).toBe('helped 6–7 people');
  });

  it('keeps the introduction and coursework as paragraphs, then lists the projects', () => {
    expect(
      educationDescription(
        school([
          'A *top* school.',
          'Core Coursework: Analysis.',
          'Core Maths Coursework (Grade A across all): Algebra.',
          '1-year research project on engines.',
          'Academic project on looms.',
        ]),
        'en',
      ),
    ).toBe(
      'A top school.\n\nCore Coursework: Analysis.\n\nCore Maths Coursework (Grade A across all): Algebra.\n\n' +
        'Projects:\n– 1-year research project on engines.\n– Academic project on looms.',
    );
    expect(educationDescription(school(['Coursework: Analysis.', 'Debate club']), 'en')).toBe(
      'Coursework: Analysis.\n\n– Debate club',
    );
    expect(educationDescription(school(['Coursework: Analysis.']), 'en')).toBe('Coursework: Analysis.');
    expect(educationDescription(school(['Thesis']), 'en')).toBe('– Thesis');
    expect(educationDescription(school([], 'Brief'), 'en')).toBe('Brief');
  });

  it('labels context, actions and results in each language, leaving out what is missing', () => {
    expect(assembleStar({ context: 'A.', actions: 'B.', results: 'C.' }, 'en')).toBe(
      '– Context & Challenge: A.\n– Actions Taken: B.\n– Results: C.',
    );
    expect(assembleStar({ context: '', actions: 'B.', results: '' }, 'fr')).toBe(
      '– Actions menées\u00a0: B.',
    );
  });
});

describe('LinkedIn headline', () => {
  it('names the role, the places and the focus areas that fit', () => {
    expect(buildHeadline(EXPORT_PROFILE, 'en')).toBe('Engineer @ Acme | Algorithms | Compilers');
    const long = withProfile({
      focusAreas: [
        { title: { en: 'x'.repeat(250) }, metadata: { displayOrder: 1 } },
        { title: { en: 'Fits' }, metadata: { displayOrder: 2 } },
      ],
    });
    expect(buildHeadline(long, 'en')).toBe('Engineer @ Acme | Fits');
    expect(buildHeadline(withProfile({ experiences: [] }), 'en')).toBe(
      'Analytical engine programmer',
    );
  });

  it('shortens schools to their acronym', () => {
    expect(shortInstitution('University of London (UoL)')).toBe('UoL');
    expect(shortInstitution('Night School (evenings)')).toBe('Night School (evenings)');
    const studying = withProfile({
      education: [
        {
          ...EXPORT_PROFILE.education[0],
          metadata: { ongoing: true, type: 'degree' },
          institution: { en: 'University of London (UoL)' },
        },
      ],
    });
    expect(currentRole(studying, 'en')).toEqual({
      role: 'BSc Mathematics Student',
      places: ['UoL'],
    });
  });
});

describe('LinkedIn About', () => {
  it('lays out the stored profile in sections', () => {
    expect(assembleAbout(storedAbout(EXPORT_PROFILE, 'en'), EXPORT_PROFILE, 'en')).toBe(
      [
        '🎓 Engineer | Acme',
        'First paragraph with impact.\n\nSecond one.',
        '🚀 Selected Projects:\n– Engine: Computes Bernoulli numbers.',
        '💼 Experience:\n– Acme: Builds the engine.',
        '🛠️ Tech Stack:\nPython',
        '📧 Email: ada@example.com\n💻 Website: ada.dev\n🐙 GitHub: github.com/ada',
      ].join('\n\n'),
    );
    const french = assembleAbout(
      { ...storedAbout(EXPORT_PROFILE, 'fr'), availability: 'Disponible en 2027.' },
      EXPORT_PROFILE,
      'fr',
    );
    expect(french).toContain('– Engine\u00a0: Computes');
    expect(french).toContain('📬 Disponible en 2027.');
  });

  it('groups tools with the programming languages first', () => {
    const skill = (name: string, subCategory: string) => ({
      _id: name,
      category: 'hard_skill',
      subCategory,
      name: { en: name },
      metadata: {},
    });
    const about = storedAbout(
      withProfile({
        skills: [
          skill('Git', 'Tools'),
          skill('Rust', 'Languages'),
          skill('Design', 'Core Competencies'),
          { ...skill('', 'Tools'), name: {} },
        ],
      }),
      'en',
    );
    expect(about.techStack).toEqual(['Rust', 'Git']);
  });

  it('drops the last projects and positions until LinkedIn’s limit is met', () => {
    const item = (title: string) => ({ title, text: 'x'.repeat(500) });
    const text = assembleAbout(
      {
        intro: 'Intro',
        projects: ['p1', 'p2', 'p3', 'p4'].map(item),
        experience: ['e1', 'e2', 'e3'].map(item),
        techStack: [],
        availability: '',
      },
      EXPORT_PROFILE,
      'en',
    );
    expect(text.length).toBeLessThanOrEqual(LINKEDIN_LIMITS.about);
    expect(text).toContain('p1');
    expect(text).toContain('e1');
    expect(text).not.toContain('p4');
  });
});
