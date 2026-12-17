import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile, ProjectItem, SkillItem } from '../api/profileTypes';
import {
  byRecency,
  escapeMarkdown,
  featuredProjects,
  groupedSkills,
  localizedList,
  richToMarkdown,
  richToPlain,
  skillNames,
  truncateText,
  yearRange,
} from './profileExport';

const skill = (
  id: string,
  name: string,
  overrides: Partial<SkillItem> = {},
): SkillItem => ({
  _id: id,
  category: 'hard_skill',
  subCategory: 'Languages',
  name: { en: name, fr: `${name}-fr` },
  metadata: { displayOrder: 0 },
  ...overrides,
});

const project = (id: string, priority: number, shown = true): ProjectItem => ({
  _id: id,
  url: '',
  timeline: { startDate: '2025-01', endDate: null },
  metadata: { showOnWebsite: shown, priorityScore: priority },
  name: { en: id },
  briefDescription: {},
  detailedDescription: {},
  techStackRefs: [],
});

const profileWith = (overrides: Partial<ProfessionalProfile>) =>
  ({ skills: [], projects: [], metadata: {}, ...overrides }) as unknown as ProfessionalProfile;

describe('profileExport', () => {
  it('picks bullets in the locale or the first language that has any', () => {
    expect(localizedList({ en: [' a ', ''], fr: ['b'] }, 'en')).toEqual(['a']);
    expect(localizedList({ en: [], fr: [' ', 'b'] }, 'pt-br')).toEqual(['b']);
    expect(localizedList({ en: [''] }, 'en')).toEqual([]);
    expect(localizedList(undefined, 'fr')).toEqual([]);
  });

  it('converts career rich text to plain text and Markdown', () => {
    expect(richToPlain('Built *fast* **tools**')).toBe('Built fast tools');
    expect(richToMarkdown('Built *fast* **tools** in C_sharp')).toBe(
      'Built **fast** *tools* in C\\_sharp',
    );
    // Spaces inside markers move outside, which Markdown needs.
    expect(richToMarkdown('a* bold *b')).toBe('a **bold** b');
    expect(escapeMarkdown('<a|b>[c]`d`')).toBe('\\<a\\|b\\>\\[c\\]\\`d\\`');
  });

  it('formats year ranges with a localized "present"', () => {
    expect(yearRange({ startDate: '2023-09', endDate: '2025-06' }, 'en')).toBe('2023–2025');
    expect(yearRange({ startDate: '2024-01', endDate: '2024-06' }, 'en')).toBe('2024');
    expect(yearRange({ startDate: '2024-01', endDate: null }, 'fr')).toBe('2024–Aujourd’hui');
    expect(yearRange({ startDate: '2024-01', endDate: null }, 'pt-br')).toBe('2024–Atual');
    expect(yearRange({ startDate: '', endDate: '2022-01' }, 'en')).toBe('2022');
    expect(yearRange({ startDate: '', endDate: null }, 'en')).toBe('');
    expect(yearRange(undefined, 'en')).toBe('');
  });

  it('resolves skill names and groups hard skills before soft skills', () => {
    const profile = profileWith({
      skills: [
        skill('rust', 'Rust', { metadata: { displayOrder: 2 } }),
        skill('py', 'Python', { metadata: { displayOrder: 1 } }),
        skill('docker', 'Docker', { subCategory: '' }),
        skill('team', 'Teamwork', { category: 'soft_skill' }),
        skill('blank', '', { name: {} }),
      ],
    });
    expect(skillNames(profile, ['py', 'missing', 'rust'], 'fr')).toEqual(['Python-fr', 'Rust-fr']);
    expect(skillNames(profile, undefined, 'en')).toEqual([]);
    expect(groupedSkills(profile, 'en')).toEqual({
      hard: [
        ['Other', ['Docker']],
        ['Languages', ['Python', 'Rust']],
      ],
      soft: ['Teamwork'],
    });
    expect(groupedSkills(profileWith({ skills: undefined }), 'en')).toEqual({ hard: [], soft: [] });
  });

  it('features the shown projects by priority within the website cap', () => {
    const profile = profileWith({
      metadata: { profilePicturePath: '', defaultLanguage: 'en', websiteMaxProjects: 2 },
      projects: [project('low', 10), project('hidden', 99, false), project('top', 90), project('mid', 50)],
    });
    expect(featuredProjects(profile).map((p) => p._id)).toEqual(['top', 'mid']);
    expect(featuredProjects(profileWith({ projects: undefined }))).toEqual([]);
  });

  it('sorts by recency and truncates at word boundaries', () => {
    const items = [
      { id: 'a', timeline: { startDate: '2022-01' } },
      { id: 'b' },
      { id: 'c', timeline: { startDate: '2025-01' } },
    ];
    expect(byRecency(items).map((item) => item.id)).toEqual(['c', 'a', 'b']);
    expect(truncateText('short', 10)).toBe('short');
    expect(truncateText('one two three four', 12)).toBe('one two…');
    expect(truncateText('abcdefghijklmnop', 8)).toBe('abcdefg…');
  });
});
