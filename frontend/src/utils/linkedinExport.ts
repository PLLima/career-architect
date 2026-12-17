import type {
  AchievementItem,
  EducationItem,
  ExperienceItem,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
  VolunteeringItem,
} from '../api/profileTypes';
import {
  byRecency,
  localized,
  localizedList,
  richToPlain,
  skillNames,
} from './profileExport';

/**
 * LinkedIn character limits as its profile editor showed them in 2026.
 * LinkedIn changes them without notice, so the UI says they are a guide.
 */
export const LINKEDIN_LIMITS = {
  headline: 220,
  about: 2600,
  positionTitle: 100,
  companyName: 100,
  positionDescription: 2000,
  educationDescription: 1000,
  projectDescription: 2000,
  volunteerDescription: 2000,
  honorDescription: 2000,
  skill: 100,
  post: 10000,
} as const;

/** LinkedIn lists at most this many skills. */
export const LINKEDIN_MAX_SKILLS = 100;

export type LinkedInGroupKey =
  | 'intro'
  | 'experiences'
  | 'education'
  | 'projects'
  | 'volunteering'
  | 'achievements'
  | 'skills'
  | 'languages';

/** One value to paste into one LinkedIn field. */
export interface LinkedInField {
  /** Stable within its block, e.g. `title` or `description`. */
  key: string;
  label: string;
  text: string;
  limit?: number;
  /** Shown for reference only (e.g. dates, chosen from LinkedIn's pickers). */
  info?: boolean;
}

/** One LinkedIn entry (a position, a school, ...) and its fields. */
export interface LinkedInBlock {
  /** Stable id (`section:itemId`) used to remember what was copied. */
  id: string;
  title: string;
  subtitle: string;
  fields: LinkedInField[];
}

export interface LinkedInGroup {
  key: LinkedInGroupKey;
  label: string;
  blocks: LinkedInBlock[];
}

/** Sections an announcement post can be drafted from. */
export type PostSection = 'projects' | 'experiences' | 'education' | 'achievements' | 'volunteering';

const MONTH_LOCALES: Record<ProfileLocale, string> = { en: 'en-US', fr: 'fr-FR', 'pt-br': 'pt-BR' };
const PRESENT: Record<ProfileLocale, string> = { en: 'Present', fr: 'Aujourd’hui', 'pt-br': 'Atual' };

/** "Jan 2024" from "2024-01" ("2024" when there is no month). */
export function monthYear(value: string | null | undefined, locale: ProfileLocale): string {
  const match = /^(\d{4})(?:-(\d{2}))?/.exec(value ?? '');
  if (!match) {
    return '';
  }
  if (!match[2]) {
    return match[1];
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat(MONTH_LOCALES[locale], {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** "Jan 2024 – Present" for LinkedIn's start/end pickers. */
export function linkedInDates(
  timeline: { startDate?: string | null; endDate?: string | null } | undefined,
  locale: ProfileLocale,
): string {
  const start = monthYear(timeline?.startDate, locale);
  const end = timeline?.endDate ? monthYear(timeline.endDate, locale) : PRESENT[locale];
  return start ? `${start} – ${end}` : '';
}

const SKILLS_LABEL: Record<ProfileLocale, string> = {
  en: 'Skills',
  fr: 'Compétences',
  'pt-br': 'Competências',
};

/** Plain-text description: the brief paragraph, "•" bullets, then the skills line. */
export function linkedInDescription(
  brief: string,
  bullets: readonly string[],
  skills: readonly string[],
  locale: ProfileLocale,
): string {
  const parts: string[] = [];
  if (brief.trim()) {
    parts.push(richToPlain(brief.trim()));
  }
  if (bullets.length > 0) {
    parts.push(bullets.map((bullet) => `• ${richToPlain(bullet)}`).join('\n'));
  }
  if (skills.length > 0) {
    // French typography: a non-breaking space before the colon.
    const colon = locale === 'fr' ? '\u00a0:' : ':';
    parts.push(`${SKILLS_LABEL[locale]}${colon} ${skills.join(' · ')}`);
  }
  return parts.join('\n\n');
}

/** LinkedIn's proficiency option for a stored level ("C1", "Native", ...). */
export function linkedInProficiency(level: string): string {
  const value = level.toLowerCase();
  if (/nativ|natal|natif|bilingu|mother|matern/.test(value)) {
    return 'Native or bilingual proficiency';
  }
  if (/\bc2\b|\bc1\b|fluent|courant|fluente/.test(value)) {
    return 'Full professional proficiency';
  }
  if (/\bb2\b/.test(value)) {
    return 'Professional working proficiency';
  }
  if (/\bb1\b/.test(value)) {
    return 'Limited working proficiency';
  }
  if (/\ba[12]\b/.test(value)) {
    return 'Elementary proficiency';
  }
  return '';
}

const field = (
  key: string,
  label: string,
  text: string,
  extra: Partial<LinkedInField> = {},
): LinkedInField[] => (text.trim() ? [{ key, label, text: text.trim(), ...extra }] : []);

function experienceBlock(
  profile: ProfessionalProfile,
  job: ExperienceItem,
  locale: ProfileLocale,
): LinkedInBlock {
  const title = localized(job.title, locale);
  const company = localized(job.company, locale);
  return {
    id: `experiences:${job._id}`,
    title: title || company,
    subtitle: [company, localized(job.location, locale)].filter(Boolean).join(' · '),
    fields: [
      ...field('title', 'Title', title, { limit: LINKEDIN_LIMITS.positionTitle }),
      ...field('company', 'Company name', company, { limit: LINKEDIN_LIMITS.companyName }),
      ...field('location', 'Location', localized(job.location, locale)),
      ...field('dates', 'Dates', linkedInDates(job.timeline, locale), { info: true }),
      ...field(
        'description',
        'Description',
        linkedInDescription(
          localized(job.briefDescription, locale),
          localizedList(job.detailedDescription, locale),
          skillNames(profile, job.techStackRefs, locale),
          locale,
        ),
        { limit: LINKEDIN_LIMITS.positionDescription },
      ),
    ],
  };
}

function educationBlock(school: EducationItem, locale: ProfileLocale): LinkedInBlock {
  const degree = localized(school.degree, locale);
  const institution = localized(school.institution, locale);
  return {
    id: `education:${school._id}`,
    title: institution || degree,
    subtitle: degree,
    fields: [
      ...field('school', 'School', institution),
      ...field('degree', 'Degree', degree),
      ...field('dates', 'Dates', linkedInDates(school.timeline, locale), { info: true }),
      ...field(
        'description',
        'Description',
        linkedInDescription(
          localized(school.briefDescription, locale),
          [
            ...localizedList(school.highlights, locale),
            ...localizedList(school.detailedDescription, locale),
          ],
          [],
          locale,
        ),
        { limit: LINKEDIN_LIMITS.educationDescription },
      ),
    ],
  };
}

function projectBlock(
  profile: ProfessionalProfile,
  project: ProjectItem,
  locale: ProfileLocale,
): LinkedInBlock {
  const name = localized(project.name, locale);
  return {
    id: `projects:${project._id}`,
    title: name,
    subtitle: linkedInDates(project.timeline, locale),
    fields: [
      ...field('name', 'Project name', name),
      ...field('dates', 'Dates', linkedInDates(project.timeline, locale), { info: true }),
      ...field(
        'description',
        'Description',
        linkedInDescription(
          localized(project.briefDescription, locale),
          localizedList(project.detailedDescription, locale),
          skillNames(profile, project.techStackRefs, locale),
          locale,
        ),
        { limit: LINKEDIN_LIMITS.projectDescription },
      ),
      ...field('link', 'Link', project.url ?? ''),
    ],
  };
}

function volunteeringBlock(entry: VolunteeringItem, locale: ProfileLocale): LinkedInBlock {
  const role = localized(entry.roleTitle, locale);
  const organization = localized(entry.organization, locale);
  return {
    id: `volunteering:${entry._id}`,
    title: role || organization,
    subtitle: organization,
    fields: [
      ...field('organization', 'Organization', organization),
      ...field('role', 'Role', role),
      ...field('dates', 'Dates', linkedInDates(entry.timeline, locale), { info: true }),
      ...field(
        'description',
        'Description',
        linkedInDescription(
          localized(entry.briefDescription, locale),
          localizedList(entry.detailedDescription, locale),
          [],
          locale,
        ),
        { limit: LINKEDIN_LIMITS.volunteerDescription },
      ),
    ],
  };
}

/** The most recent date an achievement was issued ("" when none). */
const latestIssue = (award: AchievementItem) => [...(award.dateIssued ?? [])].sort().pop() ?? '';

function achievementBlock(award: AchievementItem, locale: ProfileLocale): LinkedInBlock {
  const title =
    localized(award.metadata?.displayTitle, locale) || localized(award.awardOrRole, locale);
  const event = localized(award.event, locale);
  const issued = latestIssue(award);
  return {
    id: `achievements:${award._id}`,
    title: title || event,
    subtitle: event,
    fields: [
      ...field('title', 'Title', title),
      ...field('issuer', 'Issuer', localized(award.issuer, locale) || event),
      ...field('date', 'Issue date', monthYear(issued, locale), { info: true }),
      ...field(
        'description',
        'Description',
        [localized(award.awardOrRole, locale), event, localized(award.eventType, locale)]
          .filter(Boolean)
          .filter((part, index, all) => all.indexOf(part) === index)
          .map(richToPlain)
          .join(' · '),
        { limit: LINKEDIN_LIMITS.honorDescription },
      ),
      ...field('link', 'Link', award.link ?? ''),
    ],
  };
}

const nonEmpty = (block: LinkedInBlock) => block.fields.some((entry) => !entry.info);

/** Copy blocks for every LinkedIn profile section, in `locale`. */
export function buildLinkedInGroups(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
): LinkedInGroup[] {
  const intro: LinkedInBlock = {
    id: 'intro:profile',
    title: profile.name,
    subtitle: localized(profile.location, locale),
    fields: [
      ...field('headline', 'Headline', richToPlain(localized(profile.i18n_strings?.tagline, locale)), {
        limit: LINKEDIN_LIMITS.headline,
      }),
      ...field('about', 'About', richToPlain(localized(profile.i18n_strings?.about, locale)), {
        limit: LINKEDIN_LIMITS.about,
      }),
    ],
  };
  const skills = (profile.skills ?? [])
    .map((skill) => localized(skill.name, locale))
    .filter(Boolean);
  const longest = skills.reduce((max, name) => Math.max(max, name.length), 0);
  const skillsBlock: LinkedInBlock = {
    id: 'skills:all',
    title: `${skills.length} skills`,
    subtitle:
      skills.length > LINKEDIN_MAX_SKILLS
        ? `LinkedIn lists up to ${LINKEDIN_MAX_SKILLS}; keep your strongest.`
        : 'Add them one by one in LinkedIn’s Skills section.',
    fields: field('names', 'Skills (one per line)', skills.join('\n'), {
      limit: longest > LINKEDIN_LIMITS.skill ? LINKEDIN_LIMITS.skill : undefined,
    }),
  };
  const languages = (profile.languages ?? []).flatMap((entry) => {
    const name = localized(entry.language, locale);
    if (!name) {
      return [];
    }
    const level = localized(entry.level, locale);
    return [
      {
        id: `languages:${entry._id}`,
        title: name,
        subtitle: level,
        fields: [
          ...field('language', 'Language', name),
          ...field('proficiency', 'LinkedIn proficiency', linkedInProficiency(level), {
            info: true,
          }),
        ],
      },
    ];
  });

  return [
    { key: 'intro' as const, label: 'Headline & About', blocks: [intro].filter(nonEmpty) },
    {
      key: 'experiences' as const,
      label: 'Experience',
      blocks: byRecency(profile.experiences ?? [])
        .map((job) => experienceBlock(profile, job, locale))
        .filter(nonEmpty),
    },
    {
      key: 'education' as const,
      label: 'Education',
      blocks: byRecency(profile.education ?? [])
        .map((school) => educationBlock(school, locale))
        .filter(nonEmpty),
    },
    {
      key: 'projects' as const,
      label: 'Projects',
      blocks: byRecency(profile.projects ?? [])
        .map((project) => projectBlock(profile, project, locale))
        .filter(nonEmpty),
    },
    {
      key: 'volunteering' as const,
      label: 'Volunteering',
      blocks: byRecency(profile.volunteering ?? [])
        .map((entry) => volunteeringBlock(entry, locale))
        .filter(nonEmpty),
    },
    {
      key: 'achievements' as const,
      label: 'Honors & Awards',
      blocks: [...(profile.achievements ?? [])]
        .sort((a, b) => latestIssue(b).localeCompare(latestIssue(a)))
        .map((award) => achievementBlock(award, locale))
        .filter(nonEmpty),
    },
    { key: 'skills' as const, label: 'Skills', blocks: [skillsBlock].filter(nonEmpty) },
    { key: 'languages' as const, label: 'Languages', blocks: languages },
  ].filter((group) => group.blocks.length > 0);
}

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
