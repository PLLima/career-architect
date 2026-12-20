import type {
  LocalizedArray,
  LocalizedString,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
} from '../api/profileTypes';
import { pickLocalized } from '../components/database/sectionMeta';
import { parseCareerRichText } from './careerRichText';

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

/** Most recent first by start date (entries without one last). */
export function byRecency<T extends { timeline?: { startDate?: string | null } }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) =>
    (b.timeline?.startDate ?? '').localeCompare(a.timeline?.startDate ?? ''),
  );
}

/** Projects with a name, highest priority first, then most recent. */
export function projectsByPriority(profile: ProfessionalProfile): ProjectItem[] {
  return byRecency(profile.projects ?? [])
    .filter((project) => Object.values(project.name ?? {}).some((name) => name?.trim()))
    .sort((a, b) => (b.metadata?.priorityScore ?? 0) - (a.metadata?.priorityScore ?? 0));
}

/** "Anubis – 2D Puzzle Game" → "Anubis": the part people know the project by. */
export function shortProjectName(name: string): string {
  return name.split(/\s+[–—-]\s+|:\s+|\s+\(/)[0].trim() || name;
}
