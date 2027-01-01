import {
  PROFILE_LOCALES,
  type EducationItem,
  type ProfessionalProfile,
  type ProfileLocale,
  type SkillItem,
} from '../api/profileTypes';
import { escapeHtml, isSoftSkillCategory } from './careerRichText';
import { currentRole } from './currentStudies';
import { compactLinkLabel } from './displayLinks';
import {
  byRecency,
  localized,
  localizedList,
  projectsByPriority,
  richToPlain,
  shortProjectName,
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
  educationActivities: 500,
  projectDescription: 2000,
  volunteerDescription: 2000,
  honorDescription: 2000,
  skill: 100,
  post: 10000,
} as const;

/**
 * How the LinkedIn texts are laid out: every preference in one place, so that
 * a setup wizard can make it configurable per user later.
 */
export const LINKEDIN_STYLE = {
  bullet: '– ',
  aboutProjects: 4,
  aboutExperiences: 3,
  aboutSkillsPerGroup: 12,
  headlineFocusAreas: 4,
} as const;

interface LinkedInTexts {
  projects: string;
  experience: string;
  techStack: string;
  email: string;
  website: string;
  educationProjects: string;
  context: string;
  actions: string;
  results: string;
}

const TEXTS: Record<ProfileLocale, LinkedInTexts> = {
  en: {
    projects: '🚀 Selected Projects:',
    experience: '💼 Experience:',
    techStack: '🛠️ Tech Stack:',
    email: '📧 Email:',
    website: '💻 Website:',
    educationProjects: 'Projects:',
    context: 'Context & Challenge:',
    actions: 'Actions Taken:',
    results: 'Results:',
  },
  // French typography: a non-breaking space before the colon.
  fr: {
    projects: '🚀 Projets sélectionnés\u00a0:',
    experience: '💼 Expérience\u00a0:',
    techStack: '🛠️ Technologies\u00a0:',
    email: '📧 E-mail\u00a0:',
    website: '💻 Site web\u00a0:',
    educationProjects: 'Projets\u00a0:',
    context: 'Contexte et enjeu\u00a0:',
    actions: 'Actions menées\u00a0:',
    results: 'Résultats\u00a0:',
  },
  'pt-br': {
    projects: '🚀 Projetos selecionados:',
    experience: '💼 Experiência:',
    techStack: '🛠️ Tecnologias:',
    email: '📧 E-mail:',
    website: '💻 Site:',
    educationProjects: 'Projetos:',
    context: 'Contexto e desafio:',
    actions: 'Ações realizadas:',
    results: 'Resultados:',
  },
};

/** Career rich text as LinkedIn shows it: no markers, and "6--7" as "6–7". */
export function plainText(text: string): string {
  return richToPlain(text).replace(/(\d)--(?=\d)/g, '$1–').trim();
}

/**
 * A plain text of several lines as formatted text, one paragraph per line: pasted as plain
 * text, LinkedIn's editor drops the empty lines between sections. Undefined for a single
 * line, which needs no formatting.
 */
export function paragraphsHtml(text: string): string | undefined {
  return text.includes('\n')
    ? text
        .split('\n')
        .map((line) => `<p>${line.trim() ? escapeHtml(line) : '<br>'}</p>`)
        .join('')
    : undefined;
}

/** One "– " line per bullet, in plain text. */
function dashList(bullets: readonly string[]): string {
  return bullets.map((bullet) => `${LINKEDIN_STYLE.bullet}${plainText(bullet)}`).join('\n');
}

/** The bullets when there are any; otherwise the brief description. */
export function entryDescription(brief: string, bullets: readonly string[]): string {
  return bullets.length > 0 ? dashList(bullets) : plainText(brief);
}

const COURSEWORK_RE =
  /^[^:]{0,40}(?:coursework|courses|cours|enseignements|disciplinas|matérias)[^:]{0,60}:/i;
const PROJECT_RE = /\b(?:project|projet|projeto)/i;

/**
 * The introduction and the coursework as paragraphs, then the rest as bullets,
 * under "Projects:" when that is what they are.
 */
export function educationDescription(school: EducationItem, locale: ProfileLocale): string {
  const items = localizedList(school.detailedDescription, locale).map(plainText);
  const coursework = items.reduce(
    (last, item, index) => (COURSEWORK_RE.test(item) ? index : last),
    -1,
  );
  if (coursework === -1) {
    return entryDescription(localized(school.briefDescription, locale), items);
  }
  const rest = items.slice(coursework + 1);
  const list = dashList(rest);
  return [
    ...items.slice(0, coursework + 1),
    rest.length > 0 && rest.every((item) => PROJECT_RE.test(item))
      ? `${TEXTS[locale].educationProjects}\n${list}`
      : list,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A project told as context, actions and results. */
export interface StarContent {
  context: string;
  actions: string;
  results: string;
}

export function assembleStar(content: StarContent, locale: ProfileLocale): string {
  const t = TEXTS[locale];
  const parts: [string, string][] = [
    [t.context, content.context],
    [t.actions, content.actions],
    [t.results, content.results],
  ];
  return dashList(parts.filter(([, text]) => text).map(([label, text]) => `${label} ${text}`));
}

/** The substance of the About section, whoever writes it. */
export interface AboutContent {
  intro: string;
  projects: { title: string; text: string }[];
  experience: { title: string; text: string }[];
  techStack: string[];
  /** What the person is looking for; only when their profile says so. */
  availability: string;
}

function aboutText(
  content: AboutContent,
  profile: ProfessionalProfile,
  locale: ProfileLocale,
): string {
  const t = TEXTS[locale];
  const { role, places } = currentRole(profile, locale);
  const email = profile.contact?.email ?? '';
  const website = profile.contact?.website ?? '';
  const github = profile.contact?.github ?? '';
  const colon = locale === 'fr' ? '\u00a0:' : ':';
  const list = (title: string, items: { title: string; text: string }[]) =>
    items.length > 0
      ? `${title}\n${dashList(items.map((item) => `${item.title}${colon} ${item.text}`))}`
      : '';
  return [
    [role && `🎓 ${[role, places.join(' & ')].filter(Boolean).join(' | ')}`, content.intro]
      .filter(Boolean)
      .join('\n\n'),
    list(t.projects, content.projects),
    list(t.experience, content.experience),
    content.techStack.length > 0 ? `${t.techStack}\n${content.techStack.join(' | ')}` : '',
    content.availability && `📬 ${content.availability}`,
    [
      email && `${t.email} ${email}`,
      website && `${t.website} ${compactLinkLabel(website)}`,
      github && `🐙 GitHub${colon} ${compactLinkLabel(github)}`,
    ]
      .filter(Boolean)
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * The About section in the profile's layout, in each language of `contents`. Projects and
 * experience are left out from the end, in turn, until every language fits LinkedIn's
 * limit: the longest one decides for all, so that they stay translations of one another.
 */
export function assembleAbouts<L extends ProfileLocale>(
  contents: ReadonlyMap<L, AboutContent>,
  profile: ProfessionalProfile,
): Map<L, string> {
  const count = (key: 'projects' | 'experience') =>
    Math.max(0, ...[...contents.values()].map((content) => content[key].length));
  let projects = count('projects');
  let experience = count('experience');
  for (;;) {
    const texts = new Map(
      [...contents].map(([locale, content]) => [
        locale,
        aboutText(
          {
            ...content,
            projects: content.projects.slice(0, projects),
            experience: content.experience.slice(0, experience),
          },
          profile,
          locale,
        ),
      ]),
    );
    const fits = [...texts.values()].every((text) => text.length <= LINKEDIN_LIMITS.about);
    if (fits || (projects <= 1 && experience <= 1)) {
      return texts;
    }
    // At a tie the position goes: LinkedIn shows positions right below the About section.
    if (projects > experience) {
      projects -= 1;
    } else {
      experience -= 1;
    }
  }
}

/** Tools by sub-category, programming languages first, each group as one text. */
function techStack(profile: ProfessionalProfile, locale: ProfileLocale): string[] {
  const groups = new Map<string, string[]>();
  const isTool = (skill: SkillItem) =>
    !isSoftSkillCategory(skill.category) && skill.subCategory !== 'Core Competencies';
  for (const skill of (profile.skills ?? []).filter(isTool)) {
    const name = localized(skill.name, locale);
    if (name) {
      groups.set(skill.subCategory, [...(groups.get(skill.subCategory) ?? []), name]);
    }
  }
  const ordered = [...groups].sort(
    ([a], [b]) => Number(b === 'Languages') - Number(a === 'Languages'),
  );
  return ordered.map(([, names]) =>
    names.slice(0, LINKEDIN_STYLE.aboutSkillsPerGroup).join(', '),
  );
}

/** The About section's substance taken straight from the Career Database. */
export function storedAbout(profile: ProfessionalProfile, locale: ProfileLocale): AboutContent {
  const summarize = (title: string, brief: string) =>
    title && brief ? [{ title, text: plainText(brief) }] : [];
  return {
    intro: plainText(localized(profile.i18n_strings?.about, locale)),
    projects: projectsByPriority(profile)
      .slice(0, LINKEDIN_STYLE.aboutProjects)
      .flatMap((project) =>
        summarize(
          shortProjectName(localized(project.name, locale)),
          localized(project.briefDescription, locale),
        ),
      ),
    experience: byRecency(profile.experiences ?? [])
      .slice(0, LINKEDIN_STYLE.aboutExperiences)
      .flatMap((job) =>
        summarize(localized(job.company, locale), localized(job.briefDescription, locale)),
      ),
    techStack: techStack(profile, locale),
    availability: '',
  };
}

/** The About section taken from the Career Database, with the same entries in every language. */
export function buildAbout(profile: ProfessionalProfile, locale: ProfileLocale): string {
  const contents = new Map(PROFILE_LOCALES.map((code) => [code, storedAbout(profile, code)]));
  return assembleAbouts(contents, profile).get(locale) ?? '';
}

/** "Role @ Places | Focus | Focus", with the focus areas that fit in every language. */
export function buildHeadline(profile: ProfessionalProfile, locale: ProfileLocale): string {
  if (!currentRole(profile, locale).role) {
    return plainText(localized(profile.i18n_strings?.tagline, locale));
  }
  const areas = [...(profile.focusAreas ?? [])]
    .filter((area) => area.metadata?.isActive !== false && localized(area.title, locale))
    .sort((a, b) => (a.metadata?.displayOrder ?? 0) - (b.metadata?.displayOrder ?? 0))
    .slice(0, LINKEDIN_STYLE.headlineFocusAreas);
  let lines = PROFILE_LOCALES.map((code) => {
    const { role, places } = currentRole(profile, code);
    return [role, places.join(' & ')].filter(Boolean).join(' @ ');
  });
  for (const { title } of areas) {
    const longer = lines.map(
      (line, index) => `${line} | ${localized(title, PROFILE_LOCALES[index])}`,
    );
    if (longer.every((line) => line.length <= LINKEDIN_LIMITS.headline)) {
      lines = longer;
    }
  }
  return lines[PROFILE_LOCALES.indexOf(locale)];
}
