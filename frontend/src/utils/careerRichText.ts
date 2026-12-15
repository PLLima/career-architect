export interface RichSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

const TOKEN_RE = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/g;

/**
 * Parse Career Architect / pllima.com rich-text notation:
 * - `*text*`   -> bold
 * - `**text**` -> italic
 */
export function parseCareerRichText(input: string): RichSegment[] {
  if (!input) {
    return [];
  }
  const segments: RichSegment[] = [];
  let lastIndex = 0;
  for (const match of input.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      segments.push({ text: input.slice(lastIndex, start) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**') && raw.length > 4) {
      segments.push({ text: raw.slice(2, -2), italic: true });
    } else if (raw.startsWith('*') && raw.endsWith('*') && raw.length > 2) {
      segments.push({ text: raw.slice(1, -1), bold: true });
    } else {
      segments.push({ text: raw });
    }
    lastIndex = start + raw.length;
  }
  if (lastIndex < input.length) {
    segments.push({ text: input.slice(lastIndex) });
  }
  return segments;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Convert stored DB notation (`*bold*`, `**italic**`) into sanitized HTML
 * suitable for the WYSIWYG `contentEditable` editor.
 */
export function careerRichTextToHtml(input: string): string {
  if (!input) {
    return '';
  }
  const lines = input.split('\n');
  return lines
    .map((line) =>
      parseCareerRichText(line)
        .map((seg) => {
          const safe = escapeHtml(seg.text);
          if (seg.italic) {
            return `<em>${safe}</em>`;
          }
          if (seg.bold) {
            return `<strong>${safe}</strong>`;
          }
          return safe;
        })
        .join(''),
    )
    .join('<br>');
}

function serializeChildNodes(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\u00a0/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') {
    return '\n';
  }
  const inner = Array.from(el.childNodes).map(serializeChildNodes).join('');
  if (tag === 'strong' || tag === 'b') {
    if (!inner.trim()) {
      return inner;
    }
    return `*${inner}*`;
  }
  if (tag === 'em' || tag === 'i') {
    if (!inner.trim()) {
      return inner;
    }
    return `**${inner}**`;
  }
  if (tag === 'div' || tag === 'p') {
    return `\n${inner}`;
  }
  return inner;
}

/**
 * Serialize a `contentEditable` DOM container back to canonical DB notation
 * (`*text*` = bold, `**text**` = italic).
 */
export function domToCareerRichText(container: HTMLElement): string {
  const raw = Array.from(container.childNodes).map(serializeChildNodes).join('');
  return raw.replace(/^\n/, '').replace(/\n+$/, '');
}

const ENUM_OVERRIDES: Record<string, string> = {
  hard_skill: 'Hard Skill',
  soft_skill: 'Soft Skill',
  degree: 'Degree',
  language_course: 'Language Course',
  high_school: 'High School',
  middle_school: 'Middle School',
  technical_course: 'Technical Course',
  technical_degree: 'Technical Degree',
  certification: 'Certification',
  master_cv: 'Master CV',
  generalist_online_resume: 'Generalist Online Resume',
  targeted_resume: 'Targeted ATS Resume',
  networking_resume: 'Networking Handout',
  cover_letter: 'Cover Letter',
  online_ats: 'Targeted ATS Resume',
  in_person: 'Networking Handout',
};

/**
 * Convert internal snake_case database enum identifiers into clean UI labels
 * (e.g., `language_course` -> `Language Course`, `hard_skill` -> `Hard Skill`).
 */
export function formatEnumLabel(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) {
    return '';
  }
  const lower = cleaned.toLowerCase();
  if (ENUM_OVERRIDES[lower]) {
    return ENUM_OVERRIDES[lower];
  }
  if (!cleaned.includes('_') && !cleaned.includes('-')) {
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return cleaned
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function normalizeTemplateKey(raw: string | null | undefined): string {
  const lower = (raw ?? '').trim().toLowerCase();
  if (lower.startsWith('master_cv')) {
    return 'master_cv';
  }
  if (lower.startsWith('generalist_online_resume')) {
    return 'generalist_online_resume';
  }
  if (lower === 'networking_resume' || lower === 'in_person') {
    return 'networking_resume';
  }
  if (lower === 'targeted_resume' || lower === 'online_ats' || lower === 'general') {
    return 'targeted_resume';
  }
  if (lower === 'cover_letter') {
    return 'cover_letter';
  }
  return lower;
}

export function isSoftSkillCategory(category: string | null | undefined): boolean {
  const lower = (category ?? '').trim().toLowerCase();
  return lower.includes('soft');
}

/**
 * Match the pllima.com visual identity:
 * - Hard skills -> crimson-tinted pill
 * - Soft skills -> neutral slate/gray pill
 */
export function getSkillBadgeClasses(isSoft: boolean): string {
  return isSoft
    ? 'border border-border-subtle bg-surface-elevated text-text-secondary'
    : 'border border-accent/20 bg-accent/10 text-accent';
}
