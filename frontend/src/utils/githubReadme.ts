import type {
  AchievementItem,
  EducationItem,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
  SkillItem,
} from '../api/profileTypes';
import { isSoftSkillCategory } from './careerRichText';
import { normalizeDisplayHref } from './displayLinks';
import {
  byRecency,
  escapeMarkdown,
  localized,
  richToMarkdown,
  richToPlain,
  truncateText,
  yearRange,
} from './profileExport';
import { type BadgeGroup, type TechBadge, contactBadgeUrl, techBadges } from './techBadges';

/** Parts of the profile README the user can include. */
export type ReadmeSection =
  | 'intro'
  | 'contact'
  | 'about'
  | 'skills'
  | 'projects'
  | 'experiences'
  | 'closing';

export const README_SECTIONS: ReadonlyArray<{ key: ReadmeSection; label: string }> = [
  { key: 'intro', label: 'Greeting & Headline' },
  { key: 'contact', label: 'Contact Links' },
  { key: 'about', label: 'About Me' },
  { key: 'skills', label: 'Technical Arsenal' },
  { key: 'projects', label: 'Featured Projects' },
  { key: 'experiences', label: 'Experience' },
  { key: 'closing', label: 'Closing Line' },
];

/**
 * The README layout: every preference of the export in one place, so that a
 * setup wizard can make it configurable per user later.
 */
export const README_STYLE = {
  defaultSections: ['intro', 'contact', 'about', 'skills', 'projects', 'closing'] as ReadmeSection[],
  badgeGroups: ['languages', 'ai', 'systems'] as BadgeGroup[],
  maxProjects: 8,
  maxProjectTech: 5,
  maxHighlights: 3,
  maxExperiences: 5,
};

/** Marks the generated part, so republishing keeps whatever else the README holds. */
export const README_MARKER_START = '<!-- career-architect:start -->';
export const README_MARKER_END = '<!-- career-architect:end -->';

/** GitHub's limit for a repository description. */
export const GITHUB_DESCRIPTION_MAX = 350;

interface ReadmeTexts {
  greeting: (name: string) => string;
  student: (degree: string) => string;
  doubleDegreeHeadline: (degrees: string[]) => string;
  doubleDegree: (schools: string) => string;
  studying: string;
  and: string;
  coreFocus: string;
  highlights: string;
  basedIn: (place: string) => string;
  languages: string;
  reachMe: string;
  contactMe: string;
  website: string;
  profile: string;
  closing: (link: string) => string;
  portfolio: string;
  about: string;
  skills: string;
  badgeGroups: Record<BadgeGroup, string>;
  projects: string;
  projectColumns: [string, string, string];
  experiences: string;
}

const TEXTS: Record<ProfileLocale, ReadmeTexts> = {
  en: {
    greeting: (name) => `Hi there, I'm ${name} 👋`,
    student: (degree) => `${degree} Student`,
    doubleDegreeHeadline: (degrees) =>
      `${degrees.map((d) => d.replace(/^Bachelor of (?!Science|Arts)/i, '')).join(' & ')} Double Degree Student`,
    doubleDegree: (schools) => `Pursuing a **Double Degree** between ${schools}.`,
    studying: 'Currently studying:',
    and: 'and',
    coreFocus: 'Core Focus:',
    highlights: 'Highlights:',
    basedIn: (place) => `Based in ${place}.`,
    languages: 'Languages:',
    reachMe: 'Reach me at',
    contactMe: 'Contact Me',
    website: 'Website',
    profile: 'Profile',
    closing: (link) => `Always happy to take on new challenges. Explore more on my ${link}.`,
    portfolio: 'portfolio',
    about: 'About Me',
    skills: 'Technical Arsenal',
    badgeGroups: {
      languages: 'Languages',
      ai: 'Machine Learning & Applied AI',
      systems: 'System Architecture, Cloud & Verification',
    },
    projects: 'Featured Projects',
    projectColumns: ['Project', 'Description', 'Tech Stack'],
    experiences: 'Experience',
  },
  fr: {
    greeting: (name) => `Bonjour, je suis ${name} 👋`,
    student: (degree) => degree,
    doubleDegreeHeadline: (degrees) => `Double diplôme : ${degrees.join(' & ')}`,
    doubleDegree: (schools) => `En **double diplôme** entre ${schools}.`,
    studying: 'En formation :',
    and: 'et',
    coreFocus: 'Domaines de prédilection :',
    highlights: 'Temps forts :',
    basedIn: (place) => `${place}.`,
    languages: 'Langues :',
    reachMe: 'Me contacter :',
    contactMe: 'Me contacter',
    website: 'Site web',
    profile: 'Profil',
    closing: (link) => `De nouveaux défis sont toujours les bienvenus. La suite sur mon ${link}.`,
    portfolio: 'portfolio',
    about: 'À propos',
    skills: 'Compétences techniques',
    badgeGroups: {
      languages: 'Langages',
      ai: 'Machine Learning & IA appliquée',
      systems: 'Architecture système, cloud & vérification',
    },
    projects: 'Projets phares',
    projectColumns: ['Projet', 'Description', 'Technologies'],
    experiences: 'Expérience',
  },
  'pt-br': {
    greeting: (name) => `Olá, eu sou ${name} 👋`,
    student: (degree) => degree,
    doubleDegreeHeadline: (degrees) => `Duplo diploma: ${degrees.join(' & ')}`,
    doubleDegree: (schools) => `Cursando um **duplo diploma** entre ${schools}.`,
    studying: 'Em formação:',
    and: 'e',
    coreFocus: 'Foco principal:',
    highlights: 'Destaques:',
    basedIn: (place) => `${place}.`,
    languages: 'Idiomas:',
    reachMe: 'Entre em contato:',
    contactMe: 'Contato',
    website: 'Site',
    profile: 'Perfil',
    closing: (link) => `Sempre em busca de novos desafios. Veja mais no meu ${link}.`,
    portfolio: 'portfólio',
    about: 'Sobre mim',
    skills: 'Arsenal técnico',
    badgeGroups: {
      languages: 'Linguagens',
      ai: 'Machine Learning & IA aplicada',
      systems: 'Arquitetura de sistemas, nuvem & verificação',
    },
    projects: 'Projetos em destaque',
    projectColumns: ['Projeto', 'Descrição', 'Tecnologias'],
    experiences: 'Experiência',
  },
};

/** The skill sub-category that holds abilities rather than tools. */
const COMPETENCIES = 'Core Competencies';

const DOUBLE_DEGREE_RE = /double degree|dual degree|double diplôme|duplo diploma|dupla diplomação/i;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** A Markdown link, or nothing when `url` is empty. */
function markdownLink(label: string, url: string): string {
  const href = normalizeDisplayHref(url);
  const safe = href.replace(/\(/g, '%28').replace(/\)/g, '%29');
  return href ? `[${label}](${safe})` : '';
}

/** "Anubis – 2D Puzzle Game" → "Anubis": the part people know the project by. */
function shortProjectName(name: string): string {
  return name.split(/\s+[–—-]\s+|:\s+|\s+\(/)[0].trim() || name;
}

/** The projects the README can feature, highest priority first, then most recent. */
export function readmeProjects(profile: ProfessionalProfile): ProjectItem[] {
  return byRecency(profile.projects ?? [])
    .filter((project) => Object.values(project.name ?? {}).some((name) => name?.trim()))
    .sort((a, b) => (b.metadata?.priorityScore ?? 0) - (a.metadata?.priorityScore ?? 0));
}

/** The projects featured until the user picks others. */
export function defaultReadmeProjectIds(profile: ProfessionalProfile): string[] {
  return readmeProjects(profile)
    .slice(0, README_STYLE.maxProjects)
    .map((project) => project._id);
}

/** Degrees in progress, the one started first leading. */
function ongoingDegrees(profile: ProfessionalProfile): EducationItem[] {
  return byRecency(profile.education ?? [])
    .filter((item) => item.metadata?.ongoing && item.metadata.type === 'degree')
    .reverse();
}

/** True when the profile itself says the degrees form a double degree. */
function isDoubleDegree(
  profile: ProfessionalProfile,
  degrees: EducationItem[],
  locale: ProfileLocale,
): boolean {
  return (
    degrees.length === 2 &&
    [profile.i18n_strings?.about, ...degrees.map((degree) => degree.briefDescription)].some(
      (text) => DOUBLE_DEGREE_RE.test(localized(text, locale)),
    )
  );
}

/** What the person does now: their degrees, or their latest position. */
function headline(profile: ProfessionalProfile, locale: ProfileLocale): string {
  const t = TEXTS[locale];
  const degrees = ongoingDegrees(profile);
  const names = degrees.map((item) => localized(item.degree, locale)).filter(Boolean);
  if (names.length > 0) {
    return isDoubleDegree(profile, degrees, locale)
      ? t.doubleDegreeHeadline(names)
      : t.student(names.join(' & '));
  }
  const [job] = byRecency(profile.experiences ?? []);
  return [localized(job?.title, locale), localized(job?.company, locale)]
    .filter(Boolean)
    .join(' · ');
}

function introLines(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
  sections: ReadonlySet<ReadmeSection>,
): string[] {
  const t = TEXTS[locale];
  const lines: string[] = [];
  if (sections.has('intro')) {
    const role = headline(profile, locale);
    const tagline = richToPlain(localized(profile.i18n_strings?.tagline, locale));
    if (profile.name) {
      lines.push(`  <h1>${escapeHtml(t.greeting(profile.name))}</h1>`);
    }
    if (role) {
      lines.push(`  <h3>${escapeHtml(role)}</h3>`);
    }
    if (tagline) {
      lines.push(`  <p>${escapeHtml(tagline)}</p>`);
    }
  }
  if (sections.has('contact')) {
    const { website = '', linkedin = '', email = '' } = profile.contact ?? {};
    const badges = [
      {
        href: normalizeDisplayHref(website),
        src: contactBadgeUrl('Portfolio', t.website, '2563eb'),
        alt: 'Portfolio',
      },
      {
        href: normalizeDisplayHref(linkedin),
        src: contactBadgeUrl('LinkedIn', t.profile, '0a66c2'),
        alt: 'LinkedIn',
      },
      {
        href: email && `mailto:${email}`,
        src: contactBadgeUrl('Email', t.contactMe, 'ea4335', 'gmail'),
        alt: 'Email',
      },
    ].filter(({ href }) => href);
    if (badges.length > 0) {
      lines.push(
        '  <p>',
        ...badges.flatMap(({ href, src, alt }) => [
          `    <a href="${escapeHtml(href)}">`,
          `      <img src="${escapeHtml(src)}" alt="${alt}" />`,
          '    </a>',
        ]),
        '  </p>',
      );
    }
  }
  return lines.length > 0 ? ['<div align="center">', ...lines, '</div>'] : [];
}

function educationBullet(profile: ProfessionalProfile, locale: ProfileLocale): string {
  const t = TEXTS[locale];
  const degrees = ongoingDegrees(profile);
  const isDouble = isDoubleDegree(profile, degrees, locale);
  const place = (item: EducationItem) => {
    const country = localized(item.country, locale);
    return `**${escapeMarkdown(localized(item.institution, locale))}**${country ? ` (${escapeMarkdown(country)})` : ''}`;
  };
  if (isDouble) {
    // The current school leads, as it does on a CV.
    return t.doubleDegree([...degrees].reverse().map(place).join(` ${t.and} `));
  }
  const studies = degrees
    .filter((item) => localized(item.degree, locale) && localized(item.institution, locale))
    .map((item) => `${escapeMarkdown(localized(item.degree, locale))}, ${place(item)}`);
  return studies.length > 0 ? `${t.studying} ${studies.join('; ')}.` : '';
}

/** "**1st Place** at the Game Jam": the award in bold where the title starts with it. */
function achievementText(item: AchievementItem, locale: ProfileLocale): string {
  const award = richToPlain(localized(item.awardOrRole, locale));
  const event = richToPlain(localized(item.event, locale));
  const title =
    richToPlain(localized(item.metadata?.displayTitle, locale)) ||
    [award, event].filter(Boolean).join(', ');
  return award && title.startsWith(award)
    ? `**${escapeMarkdown(award)}**${escapeMarkdown(title.slice(award.length))}`
    : escapeMarkdown(title);
}

function aboutLines(profile: ProfessionalProfile, locale: ProfileLocale): string[] {
  const t = TEXTS[locale];
  const focus = [...(profile.focusAreas ?? [])]
    .filter((area) => area.metadata?.isActive !== false)
    .sort((a, b) => (a.metadata?.displayOrder ?? 0) - (b.metadata?.displayOrder ?? 0))
    .map((area) => escapeMarkdown(localized(area.title, locale)))
    .filter(Boolean);
  const latest = (item: AchievementItem) => [...(item.dateIssued ?? [])].sort().pop() ?? '';
  const highlights = [...(profile.achievements ?? [])]
    .filter((item) => item.metadata?.showOnWebsite !== false)
    .sort((a, b) => latest(b).localeCompare(latest(a)))
    .map((item) => achievementText(item, locale))
    .filter(Boolean)
    .slice(0, README_STYLE.maxHighlights);
  const place = localized(profile.location, locale).replace(/\.$/, '');
  const spoken = (profile.languages ?? []).flatMap((entry) => {
    const name = localized(entry.language, locale);
    const level = localized(entry.level, locale);
    return name ? [escapeMarkdown(level ? `${name} (${level})` : name)] : [];
  });
  const whereAndLanguages = [
    place && t.basedIn(escapeMarkdown(place)),
    spoken.length > 0 && `${t.languages} ${spoken.join(', ')}.`,
  ].filter(Boolean);
  const bullets: [string, string][] = [
    ['🎓', educationBullet(profile, locale)],
    ['🧠', focus.length > 0 ? `**${t.coreFocus}** ${focus.join(', ')}.` : ''],
    ['🏆', highlights.length > 0 ? `**${t.highlights}** ${highlights.join('; ')}.` : ''],
    ['🌍', whereAndLanguages.join(' ')],
  ];
  return bullets.filter(([, text]) => text).map(([emoji, text]) => `- ${emoji} ${text}`);
}

function skillLines(profile: ProfessionalProfile, locale: ProfileLocale): string[] {
  const ordered = [...(profile.skills ?? [])]
    .filter((skill) => !isSoftSkillCategory(skill.category))
    .sort((a, b) => (a.metadata?.displayOrder ?? 0) - (b.metadata?.displayOrder ?? 0));
  const badges = new Map<string, TechBadge>();
  for (const skill of ordered) {
    const name = localized(skill.name, locale);
    // Competencies such as "Mobile Development" are not tools: only known ones get a badge.
    const fallback: Record<string, BadgeGroup | null> = {
      Languages: 'languages',
      [COMPETENCIES]: null,
    };
    const group = skill.subCategory in fallback ? fallback[skill.subCategory] : 'systems';
    for (const badge of name ? techBadges(name, group, localized(skill.name, 'en')) : []) {
      badges.set(badge.label, badge);
    }
  }
  return README_STYLE.badgeGroups.flatMap((group) => {
    const own = [...badges.values()].filter((badge) => badge.group === group);
    return own.length > 0
      ? [
          `### ${TEXTS[locale].badgeGroups[group]}`,
          ...own.map(({ label, url }) => `![${escapeMarkdown(label)}](${url})`),
          '',
        ]
      : [];
  });
}

/** The project's technologies, tools before broader competencies, without soft skills. */
function projectTech(
  profile: ProfessionalProfile,
  project: ProjectItem,
  locale: ProfileLocale,
): string[] {
  const refs = new Set(project.techStackRefs ?? []);
  const used = (profile.skills ?? []).filter(
    (skill) => refs.has(skill._id) && !isSoftSkillCategory(skill.category),
  );
  const isTool = (skill: SkillItem) => skill.subCategory !== COMPETENCIES;
  return [...used.filter(isTool), ...used.filter((skill) => !isTool(skill))]
    .map((skill) => localized(skill.name, locale))
    .filter(Boolean)
    .slice(0, README_STYLE.maxProjectTech);
}

function projectLines(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
  projectIds: ReadonlySet<string>,
): string[] {
  const rows = readmeProjects(profile)
    .filter((project) => projectIds.has(project._id))
    .map((project) => {
      const name = `**${escapeMarkdown(shortProjectName(localized(project.name, locale)))}**`;
      // A LinkedIn media link needs a signed-in visitor, so it is not offered.
      const isPublic = project.url && !/(?:^|\.|\/)linkedin\.com\//i.test(project.url);
      const brief = richToMarkdown(localized(project.briefDescription, locale)).replace(/\s+/g, ' ');
      const stack = projectTech(profile, project, locale)
        .map((skill) => `\`${skill.replace(/[`|]/g, '')}\``);
      return `| ${(isPublic && markdownLink(name, project.url)) || name} | ${brief} | ${stack.join(', ')} |`;
    });
  const columns = TEXTS[locale].projectColumns;
  return rows.length > 0 ? [`| ${columns.join(' | ')} |`, '| :--- | :--- | :--- |', ...rows] : [];
}

function experienceLines(profile: ProfessionalProfile, locale: ProfileLocale): string[] {
  return byRecency(profile.experiences ?? [])
    .flatMap((job) => {
      const title = escapeMarkdown(localized(job.title, locale));
      const company = escapeMarkdown(localized(job.company, locale));
      if (!title && !company) {
        return [];
      }
      const at = markdownLink(company, company && job.companyUrl) || company;
      const years = yearRange(job.timeline, locale);
      const who = [title && `**${title}**`, at].filter(Boolean).join(' · ');
      return [`- ${who}${years ? ` (${years})` : ''}`];
    })
    .slice(0, README_STYLE.maxExperiences);
}

/**
 * The profile README's generated block (between the markers) in `locale`: a
 * centered introduction with contact badges, then each chosen section that has
 * content, separated by rules.
 */
export function buildProfileReadme(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
  sections: ReadonlySet<ReadmeSection>,
  projectIds: ReadonlySet<string> = new Set(defaultReadmeProjectIds(profile)),
): string {
  const t = TEXTS[locale];
  const about = sections.has('about') ? aboutLines(profile, locale) : [];
  const email = profile.contact?.email?.trim();
  if (about.length > 0 && sections.has('contact') && email) {
    about.push(`- 📫 ${t.reachMe} [**${escapeMarkdown(email)}**](mailto:${email})`);
  }
  const website = normalizeDisplayHref(profile.contact?.website ?? '');
  const parts: string[][] = [introLines(profile, locale, sections)];
  const addSection = (title: string, lines: string[]) => {
    if (lines.length > 0) {
      parts.push([`## ${title}`, '', ...lines]);
    }
  };
  addSection(`👨‍💻 ${t.about}`, about);
  if (sections.has('skills')) {
    addSection(`🛠️ ${t.skills}`, skillLines(profile, locale));
  }
  if (sections.has('projects')) {
    addSection(`🚀 ${t.projects}`, projectLines(profile, locale, projectIds));
  }
  if (sections.has('experiences')) {
    addSection(`💼 ${t.experiences}`, experienceLines(profile, locale));
  }

  const body = parts
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join('\n').trimEnd())
    .join('\n\n---\n\n');
  const closing =
    sections.has('closing') && website
      ? [
          '<br/>',
          '<div align="center">',
          `  <p><i>${t.closing(`<a href="${escapeHtml(website)}">${t.portfolio}</a>`)}</i></p>`,
          '</div>',
        ].join('\n')
      : '';
  return `${[README_MARKER_START, body, closing, README_MARKER_END].filter(Boolean).join('\n\n')}\n`;
}

export type ReadmeMergeMode = 'create' | 'replace-block' | 'replace-all';

/**
 * The README to publish: `block` replaces the generated part of `current`
 * when it has the markers, and the whole README otherwise.
 */
export function mergeProfileReadme(
  current: string,
  block: string,
): { content: string; mode: ReadmeMergeMode } {
  if (!current.trim()) {
    return { content: block, mode: 'create' };
  }
  const start = current.indexOf(README_MARKER_START);
  const end = current.indexOf(README_MARKER_END, start);
  if (start === -1 || end === -1) {
    return { content: block, mode: 'replace-all' };
  }
  const tail = current.slice(end + README_MARKER_END.length).replace(/^\r?\n/, '');
  return {
    content: `${current.slice(0, start)}${block}${tail}`,
    mode: 'replace-block',
  };
}

/** A project's brief description as a plain GitHub repository description. */
export function repositoryDescription(brief: string): string {
  return truncateText(richToPlain(brief).replace(/\s+/g, ' ').trim(), GITHUB_DESCRIPTION_MAX);
}
