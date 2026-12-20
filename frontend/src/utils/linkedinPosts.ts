import type {
  AchievementItem,
  EducationItem,
  ExperienceItem,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
  VolunteeringItem,
} from '../api/profileTypes';
import { byRecency, localized, localizedList, richToPlain, skillNames } from './profileExport';

/** Sections an announcement post can be drafted from. */
export type PostSection = 'projects' | 'experiences' | 'education' | 'achievements' | 'volunteering';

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

/**
 * A plain-text announcement post for one entry: an opener, its brief
 * description, up to three bullets, its link and hashtags from its skills.
 * The user edits it before copying; nothing is posted for them.
 */
export function buildAnnouncementPost(
  profile: ProfessionalProfile,
  source: Pick<PostSource, 'section' | 'id'>,
  locale: ProfileLocale,
): string {
  const items = profile[source.section] as unknown as { _id: string }[];
  const item = (items ?? []).find((entry) => entry._id === source.id);
  if (!item) {
    return '';
  }
  let parts: Record<string, string>;
  let brief = '';
  let bullets: string[] = [];
  let link = '';
  let skills: string[] = [];
  switch (source.section) {
    case 'projects': {
      const project = item as ProjectItem;
      parts = { name: localized(project.name, locale) };
      brief = localized(project.briefDescription, locale);
      bullets = localizedList(project.detailedDescription, locale);
      link = project.url ?? '';
      skills = skillNames(profile, project.techStackRefs, locale);
      break;
    }
    case 'experiences': {
      const job = item as ExperienceItem;
      parts = { title: localized(job.title, locale), org: localized(job.company, locale) };
      brief = localized(job.briefDescription, locale);
      bullets = localizedList(job.detailedDescription, locale);
      link = job.companyUrl ?? '';
      skills = skillNames(profile, job.techStackRefs, locale);
      break;
    }
    case 'education': {
      const school = item as EducationItem;
      parts = { title: localized(school.degree, locale), org: localized(school.institution, locale) };
      brief = localized(school.briefDescription, locale);
      bullets = localizedList(school.highlights, locale);
      link = school.institutionUrl ?? '';
      break;
    }
    case 'achievements': {
      const award = item as AchievementItem;
      parts = { title: localized(award.awardOrRole, locale), org: localized(award.event, locale) };
      brief = localized(award.eventType, locale);
      link = award.link ?? '';
      break;
    }
    case 'volunteering': {
      const entry = item as VolunteeringItem;
      parts = {
        title: localized(entry.roleTitle, locale),
        org: localized(entry.organization, locale),
      };
      brief = localized(entry.briefDescription, locale);
      bullets = localizedList(entry.detailedDescription, locale);
      link = entry.organizationUrl ?? '';
      break;
    }
  }
  const hashtags = [...new Set(skills.map(toHashtag).filter(Boolean))].slice(0, MAX_HASHTAGS);
  return [
    richToPlain(OPENERS[source.section][locale](parts)).trim(),
    brief ? richToPlain(brief) : '',
    bullets
      .slice(0, MAX_POST_BULLETS)
      .map((bullet) => `• ${richToPlain(bullet)}`)
      .join('\n'),
    link.trim(),
    hashtags.join(' '),
  ]
    .filter(Boolean)
    .join('\n\n');
}
