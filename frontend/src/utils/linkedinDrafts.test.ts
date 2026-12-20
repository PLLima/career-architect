import { afterEach, describe, expect, it } from 'vitest';
import type { LinkedInTextDraft } from '../api/linkedinTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  loadFieldDrafts,
  saveFieldDrafts,
  withDrafts,
  writableText,
  writtenFields,
} from './linkedinDrafts';
import { buildLinkedInGroups } from './linkedinExport';

const EMPTY: LinkedInTextDraft = {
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
  warnings: [],
  model_used: '',
};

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
      { ...EMPTY, headline: 'Engineer @ Acme', intro: 'I build engines.' },
      EXPORT_PROFILE,
      'en',
    );
    expect(intro.headline).toBe('Engineer @ Acme');
    // The stored tools fill in when the model chose none.
    expect(intro.about).toContain('I build engines.\n\n🛠️ Tech Stack:\nPython');
    expect(
      writtenFields('profileCore', { ...EMPTY, intro: 'Hi.', tech_stack: ['Ada, C'] }, EXPORT_PROFILE, 'en'),
    ).toEqual({ about: expect.stringContaining('🛠️ Tech Stack:\nAda, C') });
    expect(writtenFields('profileCore', EMPTY, EXPORT_PROFILE, 'en')).toEqual({});

    expect(
      writtenFields('projects', { ...EMPTY, context: 'A.', results: 'B.' }, EXPORT_PROFILE, 'en'),
    ).toEqual({ description: '– Context & Challenge: A.\n– Results: B.' });
    expect(
      writtenFields('achievements', { ...EMPTY, description: 'Won.' }, EXPORT_PROFILE, 'en'),
    ).toEqual({ description: 'Won.' });
  });

  it('puts written texts in place and tells when the entry changed since', () => {
    const groups = buildLinkedInGroups(EXPORT_PROFILE, 'en');
    const drafts = {
      'en:projects:p1:description': {
        text: 'Written',
        base: 'Computes Bernoulli numbers.',
        warnings: ['Check'],
      },
      'en:projects:p2:description': { text: 'New text', base: 'Old', warnings: [] },
      'fr:projects:p1:description': { text: 'Écrit', base: '', warnings: [] },
    };
    const projects = withDrafts(groups, drafts, 'en').find((group) => group.key === 'projects');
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
    expect(withDrafts(groups, {}, 'en')).toEqual(groups);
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
