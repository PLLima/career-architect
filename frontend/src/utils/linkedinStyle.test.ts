import { describe, expect, it } from 'vitest';
import {
  PROFILE_LOCALES,
  type EducationItem,
  type ProfessionalProfile,
  type ProfileLocale,
} from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  LINKEDIN_LIMITS,
  assembleAbouts,
  assembleStar,
  buildAbout,
  buildHeadline,
  educationDescription,
  entryDescription,
  paragraphsHtml,
  plainText,
  storedAbout,
  type AboutContent,
} from './linkedinStyle';

const assembleAbout = (content: AboutContent, profile: ProfessionalProfile, locale: ProfileLocale) =>
  assembleAbouts(new Map([[locale, content]]), profile).get(locale) ?? '';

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

  it('names the same focus areas in every language', () => {
    const profile = withProfile({
      focusAreas: [
        { title: { en: 'Short', fr: 'x'.repeat(250) }, metadata: { displayOrder: 1 } },
        { title: { en: 'Looms', fr: 'Métiers', 'pt-br': 'Teares' }, metadata: { displayOrder: 2 } },
      ],
    });
    expect(PROFILE_LOCALES.map((locale) => buildHeadline(profile, locale))).toEqual([
      'Engineer @ Acme | Looms',
      'Engineer @ Acme | Métiers',
      'Engineer @ Acme | Teares',
    ]);
  });
});

describe('Formatted copy', () => {
  it('has a paragraph per line, with empty ones between sections', () => {
    expect(paragraphsHtml('Intro\n\n– R&D <3\n– Two')).toBe(
      '<p>Intro</p><p><br></p><p>– R&amp;D &lt;3</p><p>– Two</p>',
    );
    expect(paragraphsHtml('One line')).toBeUndefined();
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

  it('keeps the same entries in every language when only one is too long', () => {
    const text = (length: number) => ({ en: 'x'.repeat(300), fr: 'x'.repeat(length) });
    const about = (length: number) => {
      const profile = withProfile({
        projects: ['P1', 'P2', 'P3'].map((name, index) => ({
          ...EXPORT_PROFILE.projects[0],
          _id: name,
          name: { en: name },
          metadata: { priorityScore: 9 - index },
          briefDescription: text(length),
        })),
        experiences: ['E1', 'E2', 'E3'].map((name, index) => ({
          ...EXPORT_PROFILE.experiences[0],
          _id: name,
          company: { en: name },
          timeline: { startDate: `202${5 - index}-01`, endDate: `202${5 - index}-02` },
          briefDescription: text(length),
        })),
      });
      return PROFILE_LOCALES.map((locale) => {
        const built = buildAbout(profile, locale);
        expect(built.length).toBeLessThanOrEqual(LINKEDIN_LIMITS.about);
        return built.match(/(?<=^– )[PE]\d/gm);
      });
    };
    const all = ['P1', 'P2', 'P3', 'E1', 'E2', 'E3'];
    expect(about(300)).toEqual([all, all, all]);
    // At a tie, a position goes before a project.
    const fitting = ['P1', 'P2', 'P3', 'E1', 'E2'];
    expect(about(420)).toEqual([fitting, fitting, fitting]);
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
