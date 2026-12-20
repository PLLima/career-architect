import { describe, expect, it } from 'vitest';
import { EXPORT_PROFILE } from '../test/exportProfile';
import { buildAnnouncementPost, postSources, toHashtag } from './linkedinPosts';

describe('announcement posts', () => {
  it('turns skill names into hashtags', () => {
    expect(toHashtag('C++')).toBe('#Cpp');
    expect(toHashtag('C#')).toBe('#CSharp');
    expect(toHashtag('machine learning')).toBe('#MachineLearning');
    expect(toHashtag('Node.js')).toBe('#NodeJs');
    expect(toHashtag('Análise')).toBe('#Analise');
    expect(toHashtag('!!!')).toBe('');
  });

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
