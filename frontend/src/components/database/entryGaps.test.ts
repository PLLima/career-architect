import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../../api/profileTypes';
import { countGaps, gapsOf, readRecord } from './entryGaps';

const everywhere = { en: 'Text.', fr: 'Texte.', 'pt-br': 'Texto.' };

const recordOf = (sections: object) => readRecord(sections as ProfessionalProfile);

const namesOf = (...args: Parameters<typeof gapsOf>) => gapsOf(...args).map(({ name }) => name);

describe('what an entry still needs', () => {
  it('asks only for the languages that the record is written in', () => {
    const record = recordOf({
      projects: [{ briefDescription: { en: 'Text.', fr: 'Texte.' } }],
      experiences: [{ briefDescription: { en: 'Text.' }, detailedDescription: { en: ['One.'] } }],
      focusAreas: [{ description: { en: 'Text.', fr: 'Texte.', 'pt-br': ' ' } }],
    });
    expect(record.languages).toEqual(['en', 'fr']);
    expect(namesOf('projects', { briefDescription: { en: 'Text.' } }, record)).toEqual([
      'Text missing in French',
    ]);
    const inEnglish = recordOf({ projects: [{ briefDescription: { en: 'Text.' } }] });
    expect(namesOf('projects', { briefDescription: { en: 'Text.' } }, inEnglish)).toEqual([]);
    expect(readRecord(null)).toEqual({ languages: [], usesOfSkill: new Map() });
  });

  it('says which texts are missing, in which language', () => {
    const record = recordOf({ projects: [{ briefDescription: everywhere }] });
    const [gap] = gapsOf(
      'education',
      {
        resumeDescription: { en: 'Text.', fr: 'Texte.' },
        highlights: { en: ['One.'], fr: ['', ' '], 'pt-br': ['Um.'] },
        // Nothing in any language: left out on purpose.
        detailedDescription: { en: [] },
      },
      record,
    );
    expect(gap.name).toBe('Text missing in French and Portuguese (Brazil)');
    expect(gap.advice).toBe(
      'French: Highlights. Portuguese (Brazil): Resume summary description. ' +
        'Another language is shown there instead.',
    );
  });

  it('wants a description where a document prints one', () => {
    const record = recordOf({});
    for (const section of ['experiences', 'projects', 'volunteering'] as const) {
      expect(namesOf(section, {}, record)).toEqual(['No description yet']);
      expect(namesOf(section, { detailedDescription: { en: ['One.'] } }, record)).toEqual([]);
    }
    for (const section of ['education', 'interests', 'focusAreas', 'languages'] as const) {
      expect(namesOf(section, {}, record)).toEqual([]);
    }
  });

  it('knows which entries use a skill, and which skills nothing uses', () => {
    const record = recordOf({
      experiences: [{ _id: 'e', techStackRefs: ['used'] }],
      projects: [{ _id: 'p', techStackRefs: ['used', 'other'] }, { _id: 'q' }],
    });
    expect(record.usesOfSkill.get('used')?.map(({ item }) => item._id)).toEqual(['e', 'p']);
    expect(namesOf('skills', { _id: 'used', category: 'hard_skill' }, record)).toEqual([]);
    expect(namesOf('skills', { _id: 'new', category: 'hard_skill' }, record)).toEqual([
      'Not linked yet',
    ]);
    expect(namesOf('skills', { _id: 'new', category: 'soft_skill' }, record)).toEqual([]);
  });

  it('counts the entries that need something, by section', () => {
    const counts = countGaps({
      projects: [{ briefDescription: everywhere }, { briefDescription: { en: 'Text.' } }, {}],
      skills: [{ _id: 's', category: 'hard_skill' }],
    } as unknown as ProfessionalProfile);
    expect(counts).toMatchObject({ projects: 2, skills: 1, experiences: 0, languages: 0 });
  });
});
