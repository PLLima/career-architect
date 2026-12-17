import type { ProfessionalProfile, ProfileLocale } from '../api/profileTypes';
import { normalizeDisplayHref } from './displayLinks';
import {
  byRecency,
  escapeMarkdown,
  featuredProjects,
  groupedSkills,
  localized,
  richToMarkdown,
  richToPlain,
  skillNames,
  truncateText,
  yearRange,
} from './profileExport';

/** Parts of the profile README the user can include. */
export type ReadmeSection =
  | 'about'
  | 'focusAreas'
  | 'projects'
  | 'experiences'
  | 'skills'
  | 'languages'
  | 'contact';

export const README_SECTIONS: ReadonlyArray<{ key: ReadmeSection; label: string }> = [
  { key: 'about', label: 'Tagline & About' },
  { key: 'focusAreas', label: 'Focus Areas' },
  { key: 'projects', label: 'Featured Projects' },
  { key: 'experiences', label: 'Experiences' },
  { key: 'skills', label: 'Skills' },
  { key: 'languages', label: 'Languages' },
  { key: 'contact', label: 'Contact Links' },
];

/** Marks the generated part, so republishing keeps whatever else the README holds. */
export const README_MARKER_START = '<!-- career-architect:start -->';
export const README_MARKER_END = '<!-- career-architect:end -->';

/** GitHub's limit for a repository description. */
export const GITHUB_DESCRIPTION_MAX = 350;

const MAX_README_EXPERIENCES = 5;

const HEADINGS: Record<
  ProfileLocale,
  Record<Exclude<ReadmeSection, 'about'> | 'softSkills' | 'website', string>
> = {
  en: {
    focusAreas: 'What I focus on',
    projects: 'Featured projects',
    experiences: 'Experience',
    skills: 'Skills',
    softSkills: 'Soft skills',
    languages: 'Languages',
    contact: 'Contact',
    website: 'Website',
  },
  fr: {
    focusAreas: 'Mes domaines',
    projects: 'Projets phares',
    experiences: 'Expérience',
    skills: 'Compétences',
    softSkills: 'Savoir-être',
    languages: 'Langues',
    contact: 'Contact',
    website: 'Site web',
  },
  'pt-br': {
    focusAreas: 'Áreas de atuação',
    projects: 'Projetos em destaque',
    experiences: 'Experiência',
    skills: 'Competências',
    softSkills: 'Competências comportamentais',
    languages: 'Idiomas',
    contact: 'Contato',
    website: 'Site',
  },
};

/** A Markdown link, or nothing when `url` is empty. */
function markdownLink(label: string, url: string): string {
  const href = normalizeDisplayHref(url);
  const safe = href.replace(/\(/g, '%28').replace(/\)/g, '%29');
  return href ? `[${escapeMarkdown(label)}](${safe})` : '';
}

function section(title: string, lines: string[]): string[] {
  return lines.length > 0 ? [`## ${title}`, '', ...lines, ''] : [];
}

/**
 * The profile README's generated block (between the markers) in `locale`:
 * name, tagline and about, then each chosen section that has content.
 */
export function buildProfileReadme(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
  sections: ReadonlySet<ReadmeSection>,
): string {
  const t = HEADINGS[locale];
  const lines: string[] = [README_MARKER_START, `# ${escapeMarkdown(profile.name || 'Hello')}`, ''];

  if (sections.has('about')) {
    const tagline = localized(profile.i18n_strings?.tagline, locale);
    const about = localized(profile.i18n_strings?.about, locale);
    const place = localized(profile.location, locale);
    if (tagline) {
      lines.push(`**${escapeMarkdown(richToPlain(tagline))}**`, '');
    }
    if (place) {
      lines.push(`📍 ${escapeMarkdown(place)}`, '');
    }
    for (const paragraph of about.split(/\n\s*\n/)) {
      if (paragraph.trim()) {
        lines.push(richToMarkdown(paragraph.trim()), '');
      }
    }
  }

  if (sections.has('focusAreas')) {
    const areas = [...(profile.focusAreas ?? [])]
      .filter((area) => area.metadata?.isActive !== false)
      .sort((a, b) => (a.metadata?.displayOrder ?? 0) - (b.metadata?.displayOrder ?? 0));
    lines.push(
      ...section(
        t.focusAreas,
        areas.flatMap((area) => {
          const title = localized(area.title, locale);
          const description = localized(area.description, locale);
          if (!title) {
            return [];
          }
          return [
            `- **${escapeMarkdown(title)}**${description ? `: ${richToMarkdown(description)}` : ''}`,
          ];
        }),
      ),
    );
  }

  if (sections.has('projects')) {
    lines.push(
      ...section(
        t.projects,
        featuredProjects(profile).flatMap((project) => {
          const name = localized(project.name, locale);
          if (!name) {
            return [];
          }
          const title = markdownLink(name, project.url) || escapeMarkdown(name);
          const years = yearRange(project.timeline, locale);
          const brief = localized(project.briefDescription, locale);
          const stack = skillNames(profile, project.techStackRefs, locale);
          return [
            [
              `- **${title}**${years ? ` (${years})` : ''}`,
              brief ? `: ${richToMarkdown(brief)}` : '',
              stack.length > 0 ? ` *${stack.map(escapeMarkdown).join(' · ')}*` : '',
            ].join(''),
          ];
        }),
      ),
    );
  }

  if (sections.has('experiences')) {
    lines.push(
      ...section(
        t.experiences,
        byRecency(profile.experiences ?? [])
          .slice(0, MAX_README_EXPERIENCES)
          .flatMap((job) => {
            const title = localized(job.title, locale);
            const company = localized(job.company, locale);
            if (!title && !company) {
              return [];
            }
            const at = markdownLink(company, job.companyUrl) || escapeMarkdown(company);
            const years = yearRange(job.timeline, locale);
            return [
              `- **${escapeMarkdown(title)}**${at ? ` · ${at}` : ''}${years ? ` (${years})` : ''}`,
            ];
          }),
      ),
    );
  }

  if (sections.has('skills')) {
    const { hard, soft } = groupedSkills(profile, locale);
    const skillLines = hard.map(
      ([group, names]) =>
        `- **${escapeMarkdown(group)}:** ${names.map(escapeMarkdown).join(' · ')}`,
    );
    if (soft.length > 0) {
      skillLines.push(`- **${t.softSkills}:** ${soft.map(escapeMarkdown).join(' · ')}`);
    }
    lines.push(...section(t.skills, skillLines));
  }

  if (sections.has('languages')) {
    const spoken = (profile.languages ?? []).flatMap((entry) => {
      const name = localized(entry.language, locale);
      const level = localized(entry.level, locale);
      return name ? [`${escapeMarkdown(name)}${level ? ` (${escapeMarkdown(level)})` : ''}`] : [];
    });
    lines.push(...section(t.languages, spoken.length > 0 ? [spoken.join(' · ')] : []));
  }

  if (sections.has('contact')) {
    const links = [
      markdownLink(t.website, profile.contact?.website ?? ''),
      markdownLink('LinkedIn', profile.contact?.linkedin ?? ''),
    ].filter(Boolean);
    lines.push(...section(t.contact, links.length > 0 ? [links.join(' · ')] : []));
  }

  while (lines[lines.length - 1] === '') {
    lines.pop();
  }
  lines.push('', README_MARKER_END);
  return `${lines.join('\n')}\n`;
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
