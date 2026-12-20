import type {
  AchievementItem,
  EducationItem,
  ExperienceItem,
  LocalizedString,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
  VolunteeringItem,
} from '../api/profileTypes';
import type { LinkedInPostDraft, PostSection, PostText } from '../api/linkedinTypes';
import { normalizeDisplayHref } from './displayLinks';
import { isLinkedIn, isRepository, isVideo } from './linkedinMedia';
import { byRecency, localized, localizedList, richToPlain, skillNames } from './profileExport';

export type { PostSection } from '../api/linkedinTypes';

/** The languages a post can hold, in the order they appear in it. */
export const POST_LOCALES: readonly ProfileLocale[] = ['en', 'fr', 'pt-br'];

/** What a post says, before it is laid out. */
export type PostContent = Pick<LinkedInPostDraft, 'languages' | 'hashtags'>;

const POST_TEXTS: Record<ProfileLocale, { name: string; label: string; shipped: string; points: string }> = {
  en: { name: 'English', label: '[🇺🇸 EN]', shipped: '🛠️ What we shipped:', points: '✨ Highlights:' },
  fr: {
    name: 'French',
    label: '[🇫🇷 FR]',
    shipped: '🛠️ Ce que nous avons livré\u00a0:',
    points: '✨ Points forts\u00a0:',
  },
  'pt-br': {
    name: 'Portuguese',
    label: '[🇧🇷 PT-BR]',
    shipped: '🛠️ O que entregamos:',
    points: '✨ Destaques:',
  },
};

export const postLocaleName = (locale: ProfileLocale) => POST_TEXTS[locale].name;

/** A hashtag from a skill name ("C++" → "#Cpp", "Machine Learning" → "#MachineLearning"). */
export function toHashtag(name: string): string {
  const word = name
    .replace(/\+\+/g, 'pp')
    .replace(/#/g, 'Sharp')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
  return word ? `#${word}` : '';
}

const MAX_POST_BULLETS = 3;
const MAX_HASHTAGS = 5;
const BULLET_EMOJI = '🔹';

type Opener = (parts: Record<string, string>) => string;

const colon = (locale: ProfileLocale) => (locale === 'fr' ? '\u00a0:' : ':');

const OPENERS: Record<PostSection, Record<ProfileLocale, Opener>> = {
  projects: {
    en: ({ name }) => `New project: ${name}`,
    fr: ({ name }) => `Nouveau projet${colon('fr')} ${name}`,
    'pt-br': ({ name }) => `Novo projeto: ${name}`,
  },
  experiences: {
    en: ({ title, org }) => `New role: ${title}${org ? ` at ${org}` : ''}`,
    fr: ({ title, org }) => `Nouveau poste${colon('fr')} ${title}${org ? ` chez ${org}` : ''}`,
    'pt-br': ({ title, org }) => `Novo cargo: ${title}${org ? ` em ${org}` : ''}`,
  },
  education: {
    en: ({ title, org }) => `New chapter: ${title}${org ? `, ${org}` : ''}`,
    fr: ({ title, org }) => `Nouvelle étape${colon('fr')} ${title}${org ? `, ${org}` : ''}`,
    'pt-br': ({ title, org }) => `Nova etapa: ${title}${org ? `, ${org}` : ''}`,
  },
  achievements: {
    en: ({ title, org }) => `Recognition: ${title}${org ? ` — ${org}` : ''}`,
    fr: ({ title, org }) => `Distinction${colon('fr')} ${title}${org ? ` — ${org}` : ''}`,
    'pt-br': ({ title, org }) => `Reconhecimento: ${title}${org ? ` — ${org}` : ''}`,
  },
  volunteering: {
    en: ({ title, org }) => `Volunteering: ${title}${org ? ` at ${org}` : ''}`,
    fr: ({ title, org }) => `Bénévolat${colon('fr')} ${title}${org ? ` chez ${org}` : ''}`,
    'pt-br': ({ title, org }) => `Voluntariado: ${title}${org ? ` em ${org}` : ''}`,
  },
};

/** An entry an announcement post can be drafted from. */
export interface PostSource {
  section: PostSection;
  id: string;
  label: string;
}

/** Every entry that can be announced, most recent first within each section. */
export function postSources(profile: ProfessionalProfile, locale: ProfileLocale): PostSource[] {
  const fromList = <T extends { _id: string }>(
    section: PostSection,
    items: readonly T[],
    label: (item: T) => string,
  ) =>
    items.flatMap((item) => {
      const text = label(item);
      return text ? [{ section, id: item._id, label: text }] : [];
    });
  return [
    ...fromList('projects', byRecency(profile.projects ?? []), (p) => localized(p.name, locale)),
    ...fromList('experiences', byRecency(profile.experiences ?? []), (e) =>
      [localized(e.title, locale), localized(e.company, locale)].filter(Boolean).join(' · '),
    ),
    ...fromList('education', byRecency(profile.education ?? []), (e) =>
      [localized(e.degree, locale), localized(e.institution, locale)].filter(Boolean).join(' · '),
    ),
    ...fromList('achievements', profile.achievements ?? [], (a) =>
      [localized(a.awardOrRole, locale), localized(a.event, locale)].filter(Boolean).join(' · '),
    ),
    ...fromList('volunteering', byRecency(profile.volunteering ?? []), (v) =>
      [localized(v.roleTitle, locale), localized(v.organization, locale)]
        .filter(Boolean)
        .join(' · '),
    ),
  ];
}

interface EntryParts {
  /** What the opener names: a project, or a title and its organization. */
  opener: Record<string, string>;
  /** The entry's own name, to tell which languages it is written in. */
  label: LocalizedString | undefined;
  brief: string;
  bullets: string[];
  link: string;
  skills: string[];
}

function entryParts(
  profile: ProfessionalProfile,
  source: Pick<PostSource, 'section' | 'id'>,
  locale: ProfileLocale,
): EntryParts | null {
  const items = profile[source.section] as unknown as { _id: string }[] | undefined;
  const item = items?.find((entry) => entry._id === source.id);
  if (!item) {
    return null;
  }
  const named = (title: LocalizedString | undefined, org: LocalizedString | undefined) => ({
    opener: { title: localized(title, locale), org: localized(org, locale) },
    label: title,
  });
  switch (source.section) {
    case 'projects': {
      const project = item as ProjectItem;
      return {
        opener: { name: localized(project.name, locale) },
        label: project.name,
        brief: localized(project.briefDescription, locale),
        bullets: localizedList(project.detailedDescription, locale),
        link: project.url ?? '',
        skills: skillNames(profile, project.techStackRefs, locale),
      };
    }
    case 'experiences': {
      const job = item as ExperienceItem;
      return {
        ...named(job.title, job.company),
        brief: localized(job.briefDescription, locale),
        bullets: localizedList(job.detailedDescription, locale),
        link: job.companyUrl ?? '',
        skills: skillNames(profile, job.techStackRefs, locale),
      };
    }
    case 'education': {
      const school = item as EducationItem;
      return {
        ...named(school.degree, school.institution),
        brief: localized(school.briefDescription, locale),
        bullets: localizedList(school.highlights, locale),
        link: school.institutionUrl ?? '',
        skills: [],
      };
    }
    case 'achievements': {
      const award = item as AchievementItem;
      return {
        ...named(award.awardOrRole, award.event),
        brief: localized(award.eventType, locale),
        bullets: [],
        link: award.link ?? '',
        skills: [],
      };
    }
    case 'volunteering': {
      const entry = item as VolunteeringItem;
      return {
        ...named(entry.roleTitle, entry.organization),
        brief: localized(entry.briefDescription, locale),
        bullets: localizedList(entry.detailedDescription, locale),
        link: entry.organizationUrl ?? '',
        skills: [],
      };
    }
  }
}

/** What the Career Database alone can say about an entry, in every language. */
export function storedPost(
  profile: ProfessionalProfile,
  source: Pick<PostSource, 'section' | 'id'>,
): PostContent {
  const parts = POST_LOCALES.flatMap((locale) => {
    const entry = entryParts(profile, source, locale);
    return entry ? [{ locale, entry }] : [];
  });
  const skills = parts[0]?.entry.skills ?? [];
  return {
    languages: Object.fromEntries(
      parts.map(({ locale, entry }): [ProfileLocale, PostText] => [
        locale,
        {
          hook: richToPlain(OPENERS[source.section][locale](entry.opener)).trim(),
          story: entry.brief,
          highlights: entry.bullets
            .slice(0, MAX_POST_BULLETS)
            .map((text) => ({ emoji: BULLET_EMOJI, text })),
          thanks: '',
        },
      ]),
    ),
    hashtags: [...new Set(skills.map((name) => toHashtag(name).slice(1)).filter(Boolean))].slice(
      0,
      MAX_HASHTAGS,
    ),
  };
}

/** The languages the entry itself is written in (English when none is). */
export function writtenLocales(
  profile: ProfessionalProfile,
  source: Pick<PostSource, 'section' | 'id'>,
): ProfileLocale[] {
  const label = entryParts(profile, source, 'en')?.label;
  const own = POST_LOCALES.filter((locale) => label?.[locale]?.trim());
  return own.length > 0 ? own : ['en'];
}

/** The entry's own link, unless it is already on LinkedIn. */
export function postLinks(
  profile: ProfessionalProfile,
  source: Pick<PostSource, 'section' | 'id'>,
): string[] {
  const link = normalizeDisplayHref(entryParts(profile, source, 'en')?.link ?? '');
  return link && !isLinkedIn(link) ? [link] : [];
}

/** "▶️ Demo: …" and "💻 Code: …" first, then any other link. */
function linkLines(links: readonly string[]): string[] {
  const kinds: [string, (url: string) => boolean][] = [
    ['▶️ Demo', isVideo],
    ['💻 Code', isRepository],
    ['🔗 Link', (url) => !isVideo(url) && !isRepository(url)],
  ];
  return kinds.flatMap(([label, matches]) =>
    links.filter(matches).map((url) => `${label}: ${url}`),
  );
}

/**
 * The post in the user's layout: one block per language, then the links and
 * hashtags once. Bold is marked `*like this*`.
 */
export function assemblePost(
  content: PostContent,
  section: PostSection,
  locales: readonly ProfileLocale[],
  links: readonly string[],
): string {
  const written = POST_LOCALES.flatMap((locale) => {
    const text = content.languages[locale];
    return locales.includes(locale) && text ? [{ texts: POST_TEXTS[locale], text }] : [];
  });
  const blocks = written.map(({ texts, text }) =>
    [
      [locales.length > 1 && texts.label, text.hook && `*${text.hook}*`].filter(Boolean).join('\n'),
      text.story.trim(),
      text.highlights.length > 0 &&
        [
          `*${section === 'projects' ? texts.shipped : texts.points}*`,
          ...text.highlights.map((point) => `${point.emoji} ${point.text}`),
        ].join('\n'),
      text.thanks,
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
  return [
    ...blocks,
    linkLines(links).join('\n'),
    content.hashtags.map((tag) => `#${tag}`).join(' '),
  ]
    .filter(Boolean)
    .join('\n\n');
}
