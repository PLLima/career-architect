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
  skillNames,
} from './profileExport';
import {
  type MediaIdea,
  achievementMedia,
  educationMedia,
  experienceMedia,
  projectMedia,
  volunteeringMedia,
} from './linkedinMedia';
import {
  LINKEDIN_LIMITS,
  assembleAbout,
  buildHeadline,
  educationDescription,
  entryDescription,
  plainText,
  storedAbout,
} from './linkedinStyle';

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
  /** Set when LinkedIn takes the values one by one (skills); `text` holds one per line. */
  pills?: string[];
  /** A short tip on how to use the field. */
  hint?: string;
  /** Set when a model wrote the text: what to check, and whether the profile changed since. */
  draft?: { warnings: string[]; outdated: boolean };
}

/** One LinkedIn entry (a position, a school, ...) and its fields. */
export interface LinkedInBlock {
  /** Stable id (`section:itemId`) used to remember what was copied. */
  id: string;
  title: string;
  subtitle: string;
  fields: LinkedInField[];
  /** Links and pictures worth adding to the entry on LinkedIn. */
  media: MediaIdea[];
  /** Most recent date, for sorting and filtering by year ("" when none). */
  date: string;
  organization: string;
}

export interface LinkedInGroup {
  key: LinkedInGroupKey;
  label: string;
  blocks: LinkedInBlock[];
}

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

/** The date an entry is sorted and filtered by: its end, or its start while ongoing. */
const entryDate = (
  timeline: { startDate?: string | null; endDate?: string | null } | undefined,
) => (timeline?.startDate ? (timeline.endDate ?? timeline.startDate) : (timeline?.endDate ?? ''));

const skillsField = (names: string[]): LinkedInField[] =>
  field('skills', 'Skills', names.join('\n'), {
    pills: names,
    hint: 'LinkedIn takes skills one by one. Press a skill to copy it.',
  });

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
        entryDescription(
          localized(job.briefDescription, locale),
          localizedList(job.detailedDescription, locale),
        ),
        { limit: LINKEDIN_LIMITS.positionDescription },
      ),
      ...skillsField(skillNames(profile, job.techStackRefs, locale)),
    ],
    media: experienceMedia(job),
    date: entryDate(job.timeline),
    organization: company,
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
        'activities',
        'Activities and societies',
        localizedList(school.highlights, locale).map(plainText).join(' '),
        { limit: LINKEDIN_LIMITS.educationActivities },
      ),
      ...field(
        'description',
        'Description',
        educationDescription(school, locale),
        { limit: LINKEDIN_LIMITS.educationDescription },
      ),
    ],
    media: educationMedia(school),
    date: entryDate(school.timeline),
    organization: institution,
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
        entryDescription(
          localized(project.briefDescription, locale),
          localizedList(project.detailedDescription, locale),
        ),
        { limit: LINKEDIN_LIMITS.projectDescription },
      ),
      ...skillsField(skillNames(profile, project.techStackRefs, locale)),
    ],
    media: projectMedia(profile, project, locale),
    date: entryDate(project.timeline),
    organization: '',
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
        entryDescription(
          localized(entry.briefDescription, locale),
          localizedList(entry.detailedDescription, locale),
        ),
        { limit: LINKEDIN_LIMITS.volunteerDescription },
      ),
    ],
    media: volunteeringMedia(entry),
    date: entryDate(entry.timeline),
    organization,
  };
}

/** The most recent date an achievement was issued ("" when none). */
const latestIssue = (award: AchievementItem) => [...(award.dateIssued ?? [])].sort().pop() ?? '';

/** "1st place, Paris Hackathon. Hackathon." without repeating a part. */
function awardDescription(award: AchievementItem, locale: ProfileLocale): string {
  const [role, event, kind] = [award.awardOrRole, award.event, award.eventType].map((value) =>
    plainText(localized(value, locale)),
  );
  const what = [role, event].filter(Boolean).join(', ');
  const detail = kind && !what.toLowerCase().includes(kind.toLowerCase()) ? kind : '';
  return [what, detail]
    .filter(Boolean)
    .map((part) => `${part}.`)
    .join(' ');
}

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
      ...field('description', 'Description', awardDescription(award, locale), {
        limit: LINKEDIN_LIMITS.honorDescription,
      }),
    ],
    media: achievementMedia(award),
    date: issued,
    organization: localized(award.issuer, locale),
  };
}

const nonEmpty = (block: LinkedInBlock) => block.fields.some((entry) => !entry.info);

/** Ongoing entries first, then by end date, the most recent leading. */
function currentFirst<
  T extends { timeline?: { startDate?: string | null; endDate?: string | null } },
>(items: readonly T[]): T[] {
  const end = ({ timeline }: T) => timeline?.endDate ?? (timeline?.startDate ? '9999' : '');
  return byRecency(items).sort((a, b) => end(b).localeCompare(end(a)));
}

const NO_EXTRAS = { media: [], date: '', organization: '' };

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
      ...field('headline', 'Headline', buildHeadline(profile, locale), {
        limit: LINKEDIN_LIMITS.headline,
      }),
      ...(Object.values(profile.i18n_strings?.about ?? {}).some((text) => text?.trim())
        ? field('about', 'About', assembleAbout(storedAbout(profile, locale), profile, locale), {
            limit: LINKEDIN_LIMITS.about,
          })
        : []),
    ],
    ...NO_EXTRAS,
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
        : '',
    fields: skillsField(skills).map((entry) => ({
      ...entry,
      limit: longest > LINKEDIN_LIMITS.skill ? LINKEDIN_LIMITS.skill : undefined,
    })),
    ...NO_EXTRAS,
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
        ...NO_EXTRAS,
      },
    ];
  });

  return [
    { key: 'intro' as const, label: 'Headline & About', blocks: [intro].filter(nonEmpty) },
    {
      key: 'experiences' as const,
      label: 'Experience',
      blocks: currentFirst(profile.experiences ?? [])
        .map((job) => experienceBlock(profile, job, locale))
        .filter(nonEmpty),
    },
    {
      key: 'education' as const,
      label: 'Education',
      blocks: currentFirst(profile.education ?? [])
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
      blocks: currentFirst(profile.volunteering ?? [])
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
