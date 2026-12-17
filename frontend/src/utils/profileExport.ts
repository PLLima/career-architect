import type {
  LocalizedArray,
  LocalizedString,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
} from '../api/profileTypes';
import { pickLocalized } from '../components/database/sectionMeta';
import { isSoftSkillCategory, parseCareerRichText } from './careerRichText';
import { getWebsiteMaxProjects } from './websiteSlots';

/**
 * Shared helpers for exporting the Career Database to other profiles (GitHub
 * README, LinkedIn copy blocks): localized text, rich text conversion, dates
 * and the entries worth featuring.
 */

const PRESENT: Record<ProfileLocale, string> = {
  en: 'Present',
  fr: 'Aujourd’hui',
  'pt-br': 'Atual',
};

/** `value` in `locale`, falling back to another language when it is empty. */
export function localized(value: LocalizedString | undefined, locale: ProfileLocale): string {
  return pickLocalized(value, locale);
}

/** The bullets in `locale`, or the first language that has any. */
export function localizedList(
  value: LocalizedArray | undefined,
  locale: ProfileLocale,
): string[] {
  const clean = (list: string[] | undefined) => (list ?? []).map((s) => s.trim()).filter(Boolean);
  const own = clean(value?.[locale]);
  if (own.length > 0) {
    return own;
  }
  for (const list of Object.values(value ?? {})) {
    const fallback = clean(list);
    if (fallback.length > 0) {
      return fallback;
    }
  }
  return [];
}

/** Career rich text (`*bold*`, `**italic**`) without its markers. */
export function richToPlain(text: string): string {
  return parseCareerRichText(text)
    .map((segment) => segment.text)
    .join('');
}

const MARKDOWN_SPECIAL = /([\\`*_[\]<>|])/g;

/** Plain text escaped for Markdown. */
export function escapeMarkdown(text: string): string {
  return text.replace(MARKDOWN_SPECIAL, '\\$1');
}

/** Career rich text as Markdown (`*bold*` → `**bold**`, `**italic**` → `*italic*`). */
export function richToMarkdown(text: string): string {
  return parseCareerRichText(text)
    .map(({ text: raw, bold, italic }) => {
      const marker = bold ? '**' : italic ? '*' : '';
      const inner = raw.trim();
      if (!marker || !inner) {
        return escapeMarkdown(raw);
      }
      const lead = raw.slice(0, raw.length - raw.trimStart().length);
      const trail = raw.slice(raw.trimEnd().length);
      return `${lead}${marker}${escapeMarkdown(inner)}${marker}${trail}`;
    })
    .join('');
}

/** "2024–Present", "2023–2025" or "2024" (years only). */
export function yearRange(
  timeline: { startDate?: string | null; endDate?: string | null } | undefined,
  locale: ProfileLocale,
): string {
  const start = timeline?.startDate?.slice(0, 4) ?? '';
  const end = timeline?.endDate ? timeline.endDate.slice(0, 4) : PRESENT[locale];
  if (!start) {
    return timeline?.endDate ? end : '';
  }
  return start === end ? start : `${start}–${end}`;
}

/** Names of the skills `refs` points to, in `locale`, skipping unknown ids. */
export function skillNames(
  profile: ProfessionalProfile,
  refs: readonly string[] | undefined,
  locale: ProfileLocale,
): string[] {
  const byId = new Map((profile.skills ?? []).map((skill) => [skill._id, skill]));
  return (refs ?? [])
    .map((id) => byId.get(id))
    .filter((skill) => skill !== undefined)
    .map((skill) => localized(skill.name, locale))
    .filter(Boolean);
}

/** Hard skills grouped by sub-category (display order kept), then the soft skills. */
export function groupedSkills(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
): { hard: [string, string[]][]; soft: string[] } {
  const ordered = [...(profile.skills ?? [])].sort(
    (a, b) => (a.metadata?.displayOrder ?? 0) - (b.metadata?.displayOrder ?? 0),
  );
  const hard = new Map<string, string[]>();
  const soft: string[] = [];
  for (const skill of ordered) {
    const name = localized(skill.name, locale);
    if (!name) {
      continue;
    }
    if (isSoftSkillCategory(skill.category)) {
      soft.push(name);
    } else {
      const group = skill.subCategory?.trim() || 'Other';
      hard.set(group, [...(hard.get(group) ?? []), name]);
    }
  }
  return { hard: [...hard.entries()], soft };
}

/** The projects shown on the website, highest priority first, within the website's cap. */
export function featuredProjects(profile: ProfessionalProfile): ProjectItem[] {
  return (profile.projects ?? [])
    .filter((project) => project.metadata?.showOnWebsite)
    .sort((a, b) => (b.metadata?.priorityScore ?? 0) - (a.metadata?.priorityScore ?? 0))
    .slice(0, getWebsiteMaxProjects(profile));
}

/** Most recent first by start date (entries without one last). */
export function byRecency<T extends { timeline?: { startDate?: string | null } }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) =>
    (b.timeline?.startDate ?? '').localeCompare(a.timeline?.startDate ?? ''),
  );
}

/** `text` cut at a word boundary to at most `max` characters, with an ellipsis. */
export function truncateText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace >= max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
