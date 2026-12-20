import { describe, expect, it } from 'vitest';
import { EXPORT_PROFILE } from '../test/exportProfile';
import type { PostText } from '../api/linkedinTypes';
import type { ProfessionalProfile, ProfileLocale } from '../api/profileTypes';
import {
  assemblePost,
  postLinks,
  postSources,
  storedPost,
  toHashtag,
  writtenLocales,
  type PostSource,
} from './linkedinPosts';

type Source = Pick<PostSource, 'section' | 'id'>;

/** The post the Career Database alone gives, as the editor first shows it. */
const draft = (source: Source, ...locales: ProfileLocale[]) =>
  assemblePost(
    storedPost(EXPORT_PROFILE, source),
    source.section,
    locales,
    postLinks(EXPORT_PROFILE, source),
  );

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
    expect(draft({ section: 'projects', id: 'p1' }, 'en')).toBe(
      '*New project: Engine (v2)*\n\nComputes *Bernoulli* numbers.\n\n💻 Code: https://github.com/ada/engine\n\n#Python',
    );
    expect(draft({ section: 'experiences', id: 'e1' }, 'fr')).toBe(
      '*Nouveau poste\u00a0: Engineer chez Acme*\n\nBuilds the *engine*.\n\n*✨ Points forts\u00a0:*\n🔹 Cut run time by *40%*.\n🔹 Led 3 people.\n\n🔗 Link: https://acme.example\n\n#Python',
    );
    expect(draft({ section: 'experiences', id: 'e2' }, 'pt-br')).toBe('*Novo cargo: Tutor*');
    expect(draft({ section: 'achievements', id: 'a1' }, 'en')).toBe(
      '*Recognition: 1st place — Paris Hackathon*\n\nHackathon\n\n🔗 Link: https://prize.example',
    );
    expect(draft({ section: 'projects', id: 'missing' }, 'en')).toBe('');
    const onLinkedIn = {
      ...EXPORT_PROFILE,
      projects: [{ ...EXPORT_PROFILE.projects[0], url: 'https://www.linkedin.com/posts/x' }],
    } as ProfessionalProfile;
    expect(postLinks(onLinkedIn, { section: 'projects', id: 'p1' })).toEqual([]);
  });

  it('holds one block per language and shares the links and hashtags', () => {
    const text = (hook: string, thanks = ''): PostText => ({
      hook,
      story: 'We built it.',
      highlights: [{ emoji: '⚙️', text: 'An *engine*' }],
      thanks,
    });
    const content = {
      languages: { en: text('⚡ 36 hours', 'Thanks!'), 'pt-br': text('⚡ 36 horas') },
      hashtags: ['AI', 'GSK'],
    };
    const links = ['https://a.dev', 'https://github.com/a/b', 'https://youtu.be/x'];
    expect(assemblePost(content, 'projects', ['pt-br', 'fr', 'en'], links)).toBe(
      [
        '[🇺🇸 EN]\n*⚡ 36 hours*',
        'We built it.',
        '*🛠️ What we shipped:*\n⚙️ An *engine*',
        'Thanks!',
        '[🇧🇷 PT-BR]\n*⚡ 36 horas*',
        'We built it.',
        '*🛠️ O que entregamos:*\n⚙️ An *engine*',
        '▶️ Demo: https://youtu.be/x\n💻 Code: https://github.com/a/b\n🔗 Link: https://a.dev',
        '#AI #GSK',
      ].join('\n\n'),
    );
  });

  it('starts with the languages the entry is written in', () => {
    const named = (name: object) =>
      ({
        ...EXPORT_PROFILE,
        projects: [{ ...EXPORT_PROFILE.projects[0], name }],
      }) as unknown as ProfessionalProfile;
    const source: Source = { section: 'projects', id: 'p1' };
    expect(writtenLocales(named({ en: 'Engine', 'pt-br': 'Motor', fr: ' ' }), source)).toEqual([
      'en',
      'pt-br',
    ]);
    expect(writtenLocales(named({}), source)).toEqual(['en']);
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
      ).map(([section, id]) => draft({ section, id }, locale).split('\n')[0].replace(/\*/g, '')),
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
