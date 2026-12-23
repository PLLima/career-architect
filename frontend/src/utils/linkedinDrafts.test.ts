import { afterEach, describe, expect, it } from 'vitest';
import type { LinkedInText, LinkedInTextDraft } from '../api/linkedinTypes';
import type { ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  byLocale,
  countWritten,
  loadFieldDrafts,
  rememberWritten,
  saveFieldDrafts,
  withDrafts,
  withoutDraft,
  writableText,
  writtenFields,
} from './linkedinDrafts';
import { buildLinkedInGroups } from './linkedinExport';
import { LINKEDIN_LIMITS } from './linkedinStyle';

const EMPTY: LinkedInText = {
  headline: '',
  intro: '',
  projects: [],
  experience: [],
  tech_stack: [],
  availability: '',
  context: '',
  actions: '',
  results: '',
  description: '',
};

/** The same parts in every language, but for what `french` changes. */
const draftOf = (
  parts: Partial<LinkedInText>,
  french: Partial<LinkedInText> = {},
): LinkedInTextDraft => ({
  languages: byLocale((locale) => ({ ...EMPTY, ...parts, ...(locale === 'fr' ? french : {}) })),
  warnings: [],
  model_used: '',
});

const storedOf = (profile: ProfessionalProfile) =>
  byLocale((locale) => buildLinkedInGroups(profile, locale));

describe('linkedinDrafts', () => {
  afterEach(() => window.localStorage.clear());

  it('asks only for texts the Career Database does not already have in shape', () => {
    expect(writableText('intro:profile')).toEqual({ section: 'profileCore', item_id: '' });
    expect(writableText('projects:p1')).toEqual({ section: 'projects', item_id: 'p1' });
    expect(writableText('achievements:a:1')).toEqual({ section: 'achievements', item_id: 'a:1' });
    expect(writableText('experiences:e1')).toBeNull();
  });

  it('lays the written parts out in the user’s style', () => {
    const intro = writtenFields(
      'profileCore',
      draftOf({ headline: 'Engineer @ Acme', intro: 'I build engines.' }, { intro: 'Moteurs.' }),
      EXPORT_PROFILE,
    );
    expect(intro.en.headline).toBe('Engineer @ Acme');
    // The stored tools fill in when the model chose none.
    expect(intro.en.about).toContain('I build engines.\n\n🛠️ Tech Stack:\nPython');
    expect(intro.fr.about).toContain('Moteurs.\n\n🛠️ Technologies\u00a0:\nPython');
    expect(
      writtenFields('profileCore', draftOf({ intro: 'Hi.', tech_stack: ['Ada, C'] }), EXPORT_PROFILE)
        .en,
    ).toEqual({ about: expect.stringContaining('🛠️ Tech Stack:\nAda, C') });
    expect(writtenFields('profileCore', draftOf({}), EXPORT_PROFILE).en).toEqual({});

    const project = writtenFields('projects', draftOf({ context: 'A.', results: 'B.' }), EXPORT_PROFILE);
    expect(project.en).toEqual({ description: '– Context & Challenge: A.\n– Results: B.' });
    expect(project['pt-br']).toEqual({ description: '– Contexto e desafio: A.\n– Resultados: B.' });
    expect(
      writtenFields('achievements', draftOf({ description: 'Won.' }), EXPORT_PROFILE).fr,
    ).toEqual({ description: 'Won.' });
  });

  it('keeps the same projects in every language when only one is too long', () => {
    const rows = (length: number) =>
      ['P1', 'P2', 'P3', 'P4'].map((title) => ({ title, text: 'x'.repeat(length) }));
    const written = writtenFields(
      'profileCore',
      draftOf({ intro: 'Hi.', projects: rows(100) }, { projects: rows(750) }),
      EXPORT_PROFILE,
    );
    for (const { about } of Object.values(written)) {
      expect(about.length).toBeLessThanOrEqual(LINKEDIN_LIMITS.about);
      expect(about.match(/(?<=^– )P\d/gm)).toEqual(['P1', 'P2', 'P3']);
    }
  });

  it('remembers and drops a text in every language together', () => {
    const stored = storedOf(EXPORT_PROFILE);
    const written = writtenFields(
      'projects',
      draftOf({ context: 'A.' }, { context: 'Un.' }),
      EXPORT_PROFILE,
    );
    const other = { text: 'x', base: '', warnings: [] };
    const drafts = rememberWritten({ other }, 'projects:p1', written, stored, ['Check']);
    expect(Object.keys(drafts)).toEqual([
      'other',
      'en:projects:p1:description',
      'fr:projects:p1:description',
      'pt-br:projects:p1:description',
    ]);
    expect(drafts['fr:projects:p1:description']).toEqual({
      text: '– Contexte et enjeu\u00a0: Un.',
      base: 'Computes Bernoulli numbers.',
      warnings: ['Check'],
    });
    expect(countWritten(stored, drafts)).toEqual({ en: 1, fr: 1, 'pt-br': 1 });
    // A text of an entry that is gone is not counted.
    expect(countWritten(byLocale(() => []), drafts)).toEqual({ en: 0, fr: 0, 'pt-br': 0 });
    expect(withoutDraft(drafts, 'projects:p1', 'description')).toEqual({ other });
  });

  it('puts written texts in place and tells when the entry changed since', () => {
    const stored = storedOf(EXPORT_PROFILE);
    const drafts = {
      'en:projects:p1:description': {
        text: 'Written',
        base: 'Computes Bernoulli numbers.',
        warnings: ['Check'],
      },
      'en:projects:p2:description': { text: 'New text', base: 'Old', warnings: [] },
    };
    const projects = withDrafts(stored, drafts, 'en').find((group) => group.key === 'projects');
    const [engine, notes] = projects?.blocks ?? [];
    expect(engine.fields.find((field) => field.key === 'description')).toMatchObject({
      text: 'Written',
      limit: 2000,
      draft: { warnings: ['Check'], outdated: false },
    });
    // "Notes" has no description of its own: the written one is added.
    expect(notes.fields.at(-1)).toMatchObject({
      key: 'description',
      text: 'New text',
      draft: { outdated: true },
    });
    expect(withDrafts(stored, {}, 'en')).toEqual(stored.en);
    // The French entry changed: the English text, its translation, is behind too.
    const french = { 'fr:projects:p1:description': { text: 'Écrit', base: 'Vieux', warnings: [] } };
    const [first] =
      withDrafts(stored, { ...drafts, ...french }, 'en').find(({ key }) => key === 'projects')
        ?.blocks ?? [];
    expect(first.fields.find((field) => field.key === 'description')?.draft?.outdated).toBe(true);
  });

  it('keeps drafts on this computer and ignores anything else stored there', () => {
    const draft = { text: 'a', base: 'b', warnings: [] };
    saveFieldDrafts({ k: draft });
    expect(loadFieldDrafts()).toEqual({ k: draft });
    window.localStorage.setItem(
      'career-architect:linkedin-drafts:v1',
      JSON.stringify({ k: draft, x: 'text', y: null, z: { text: 'a' } }),
    );
    expect(loadFieldDrafts()).toEqual({ k: draft });
  });
});
