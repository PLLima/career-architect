import { describe, expect, it } from 'vitest';
import type { ProfileLocale, ProfileSectionName } from '../../api/profileTypes';
import { DATABASE_NAV_ICONS } from './databaseNavIcons';
import { summarizeEntry } from './entrySummary';
import { PROFILE_SECTIONS, createEmptySectionItem } from './sectionMeta';

/** The words of a card, as they are read. */
function wordsOf(
  section: ProfileSectionName,
  item: Record<string, unknown>,
  locale: ProfileLocale = 'en',
) {
  const { title, mark, facts, states } = summarizeEntry(section, item, locale);
  return {
    title,
    mark,
    facts: facts.map(({ text }) => text),
    states: states.map(({ text }) => text),
  };
}

describe('summarizeEntry', () => {
  it('shows an entry that is still empty, or stored without its settings', () => {
    for (const { key } of PROFILE_SECTIONS) {
      for (const item of [createEmptySectionItem(key), {}]) {
        const { title, titleLang, mark, websiteSettings } = summarizeEntry(key, item);
        expect(title).toMatch(/^Untitled /);
        expect(titleLang).toBeUndefined();
        expect(mark).toBeTruthy();
        expect(websiteSettings.length).toBeGreaterThan(0);
      }
    }
  });

  it('says where and when somebody worked', () => {
    const job = {
      title: { en: 'Engineer', fr: 'Ingénieure' },
      company: { en: 'Acme Robotics' },
      location: { en: 'Paris' },
      timeline: { startDate: '2024-01', endDate: null },
      metadata: { showOnWebsite: false },
    };
    expect(wordsOf('experiences', job, 'fr')).toEqual({
      title: 'Ingénieure',
      mark: 'AR',
      facts: ['Acme Robotics', 'Paris', '2024-01 – Present'],
      states: ['Hidden from website'],
    });
    const mentor = {
      roleTitle: { en: 'Mentor' },
      organization: { en: '???' },
      timeline: { startDate: '', endDate: '2024-06' },
      metadata: { showOnWebsite: true },
    };
    expect(wordsOf('volunteering', mentor)).toEqual({
      title: 'Mentor',
      mark: DATABASE_NAV_ICONS.volunteering,
      facts: ['???', '? – 2024-06'],
      states: ['Shown on website'],
    });
  });

  it('says how much a project counts, and names a single month once', () => {
    const { facts } = wordsOf('projects', {
      name: { en: 'Engine' },
      timeline: { startDate: '2026-06', endDate: '2026-06' },
      metadata: { priorityScore: 9 },
    });
    expect(facts).toEqual(['2026-06', 'Priority 9']);
  });

  it('names the fixed choices in the language of the entry', () => {
    const school = {
      institution: { en: 'Polytechnic' },
      degree: { en: 'MSc' },
      country: { en: 'France' },
      timeline: { startDate: '2025-09', courseworkEndDate: '2027-06', endDate: '2028-12' },
      metadata: { ongoing: true, type: 'language_course' },
    };
    expect(wordsOf('education', school, 'fr')).toMatchObject({
      facts: [
        'MSc',
        'France',
        '2025-09 – 2028-12',
        'Coursework until 2027-06',
        'Cours de langue',
      ],
      states: ['En cours', 'Hidden from website'],
    });
    const { facts } = summarizeEntry('education', school, 'fr');
    expect(facts.map(({ lang }) => lang)).toEqual(['en', 'en', undefined, undefined, 'fr']);
  });

  it('names the group of a skill unless it repeats the category', () => {
    const skill = { category: 'hard_skill', subCategory: 'Languages', proficiencyLevel: 5 };
    expect(wordsOf('skills', skill).facts).toEqual(['Hard Skill', 'Languages', 'Level 5/5']);
    const soft = { category: 'soft_skill', subCategory: 'Soft Skills' };
    expect(wordsOf('skills', soft).facts).toEqual(['Soft Skill']);
    expect(wordsOf('skills', soft).mark).not.toBe(wordsOf('skills', skill).mark);
  });

  it('says when an achievement is only taking part, also when nobody chose it', () => {
    const statesOf = (awardOrRole: string, outcome = '') =>
      wordsOf('achievements', { awardOrRole: { en: awardOrRole }, metadata: { outcome } }).states;
    expect(statesOf('Participant')).toEqual(['Took part only', 'Hidden from website']);
    expect(statesOf('Selected Participant', 'participation')).toContain('Took part only');
    expect(statesOf('Participant', 'result')).toEqual(['Hidden from website']);
    expect(statesOf('Bronze Medal')).toEqual(['Hidden from website']);
  });

  it('tells what the website shows instead of the title of an achievement', () => {
    const { facts, websiteSettings } = summarizeEntry('achievements', {
      event: { en: 'Hackathon' },
      eventType: { en: 'student_competition' },
      dateIssued: ['2026-06', '2025-09'],
      metadata: { displayTitle: { fr: 'Finaliste' }, linkText: { en: 'Proof' } },
    });
    expect(facts.map(({ text }) => text)).toEqual(['2026-06, 2025-09', 'Student Competition']);
    expect(websiteSettings).toEqual([
      { label: 'Website Visibility', value: 'Hidden' },
      { label: 'Display Title', value: 'Finaliste', lang: 'fr' },
      { label: 'Link Text', value: 'Proof', lang: 'en' },
    ]);
  });

  it('says whether a focus area counts, and the standard of a language', () => {
    expect(wordsOf('focusAreas', { metadata: { isActive: true } }).states).toEqual(['Active']);
    expect(wordsOf('focusAreas', { metadata: { isActive: false } }).states).toEqual(['Inactive']);
    const french = { level: { en: 'Fluent – C1' }, frameworkOrStandard: 'CEFR' };
    expect(wordsOf('languages', french).facts).toEqual(['Fluent – C1', 'CEFR']);
  });
});
