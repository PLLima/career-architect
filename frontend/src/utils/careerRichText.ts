export type RichStyle = 'plain' | 'bold' | 'italic';

export interface RichSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export interface RichRun {
  text: string;
  style: RichStyle;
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

export function normalizeRichRuns(runs: RichRun[]): RichRun[] {
  const merged: RichRun[] = [];
  for (const run of runs) {
    const cleanText = run.text.replace(/\u200B/g, '');
    if (!cleanText) {
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev && prev.style === run.style) {
      prev.text += cleanText;
    } else {
      merged.push({ text: cleanText, style: run.style });
    }
  }
  return merged;
}

export function toRichRuns(input: string): RichRun[] {
  if (!input) {
    return [];
  }
  const lines = input.split('\n');
  const runs: RichRun[] = [];
  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) {
      runs.push({ text: '\n', style: 'plain' });
    }
    for (const seg of parseCareerRichText(line)) {
      runs.push({
        text: seg.text,
        style: seg.italic ? 'italic' : seg.bold ? 'bold' : 'plain',
      });
    }
  });
  return normalizeRichRuns(runs);
}

export function serializeRichRuns(runs: RichRun[]): string {
  const normalized = normalizeRichRuns(runs);
  const parts: string[] = [];
  for (const run of normalized) {
    if (run.style === 'plain' || !run.text.trim()) {
      parts.push(run.text);
      continue;
    }
    const delim = run.style === 'bold' ? '*' : '**';
    const lines = run.text.split('\n');
    parts.push(
      lines
        .map((line) => (line.trim() ? `${delim}${line}${delim}` : line))
        .join('\n'),
    );
  }
  return parts.join('').replace(/^\n/, '').replace(/\n+$/, '');
}

/**
 * One entry per UTF-16 code unit, the unit DOM offsets count in: an emoji is
 * two or more of them, so offsets after it still match.
 */
function expandRunChars(runs: RichRun[]): { ch: string; style: RichStyle }[] {
  const chars: { ch: string; style: RichStyle }[] = [];
  for (const run of normalizeRichRuns(runs)) {
    for (const ch of run.text.split('')) {
      chars.push({ ch, style: ch === '\n' ? 'plain' : run.style });
    }
  }
  return chars;
}

function collapseRunChars(chars: { ch: string; style: RichStyle }[]): RichRun[] {
  const out: RichRun[] = [];
  for (const item of chars) {
    const prev = out[out.length - 1];
    if (prev && prev.style === item.style) {
      prev.text += item.ch;
    } else {
      out.push({ text: item.ch, style: item.style });
    }
  }
  return out;
}

/**
 * Determine active mutually-exclusive format (`bold`, `italic`, or `none`)
 * over plain-text character range `[start, end)`.
 */
export function getSelectionFormat(
  runs: RichRun[],
  start: number,
  end: number,
): 'bold' | 'italic' | 'none' {
  if (end <= start) {
    return 'none';
  }
  const chars = expandRunChars(runs).slice(start, end);
  const nonWs = chars.filter((c) => c.ch.trim().length > 0);
  if (nonWs.length === 0) {
    return 'none';
  }
  if (nonWs.every((c) => c.style === 'bold')) {
    return 'bold';
  }
  if (nonWs.every((c) => c.style === 'italic')) {
    return 'italic';
  }
  return 'none';
}

/**
 * Toggle or switch formatting on `[start, end)` using strictly mutually-exclusive
 * states: bold -> plain on bold, italic -> plain on italic, bold <-> italic on switch.
 */
export function toggleRunFormat(
  runs: RichRun[],
  start: number,
  end: number,
  target: 'bold' | 'italic',
): RichRun[] {
  if (end <= start) {
    return normalizeRichRuns(runs);
  }
  const chars = expandRunChars(runs);
  const clampedStart = Math.max(0, Math.min(start, chars.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, chars.length));
  if (clampedEnd <= clampedStart) {
    return normalizeRichRuns(runs);
  }
  const current = getSelectionFormat(runs, clampedStart, clampedEnd);
  const nextStyle: RichStyle = current === target ? 'plain' : target;
  for (let i = clampedStart; i < clampedEnd; i += 1) {
    if (chars[i].ch !== '\n') {
      chars[i] = { ch: chars[i].ch, style: nextStyle };
    }
  }
  return collapseRunChars(chars);
}

/**
 * Split characters in `[start, end)` back to plain text (prevents WebKitGTK
 * from pulling subsequent typing back into an adjacent `<strong>`/`<em>`).
 */
export function clearRunFormatInRange(
  runs: RichRun[],
  start: number,
  end: number,
): RichRun[] {
  if (end <= start) {
    return normalizeRichRuns(runs);
  }
  const chars = expandRunChars(runs);
  const clampedStart = Math.max(0, Math.min(start, chars.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, chars.length));
  for (let i = clampedStart; i < clampedEnd; i += 1) {
    chars[i] = { ch: chars[i].ch, style: 'plain' };
  }
  return collapseRunChars(chars);
}

/**
 * Detect completed `*bold*` or `**italic**` inline delimiter patterns right
 * before `caret` and convert them into flat mutually-exclusive runs.
 */
export function autoFormatRunsAtCaret(
  runs: RichRun[],
  caret: number,
): { runs: RichRun[]; caret: number; changed: boolean } {
  const chars = expandRunChars(runs);
  const pos = Math.max(0, Math.min(caret, chars.length));
  const beforeStr = chars
    .slice(0, pos)
    .map((c) => c.ch)
    .join('');

  const italicMatch = /\*\*([^*\n]+)\*\*$/.exec(beforeStr);
  if (italicMatch) {
    const startIdx = italicMatch.index;
    const content = italicMatch[1];
    const replacement = content.split('').map((ch) => ({
      ch,
      style: 'italic' as RichStyle,
    }));
    const nextChars = [
      ...chars.slice(0, startIdx),
      ...replacement,
      ...chars.slice(pos),
    ];
    return {
      runs: collapseRunChars(nextChars),
      caret: startIdx + replacement.length,
      changed: true,
    };
  }

  const boldMatch = /(^|[^*])\*([^*\n]+)\*$/.exec(beforeStr);
  if (boldMatch) {
    const startIdx = boldMatch.index + boldMatch[1].length;
    const content = boldMatch[2];
    const replacement = content.split('').map((ch) => ({
      ch,
      style: 'bold' as RichStyle,
    }));
    const nextChars = [
      ...chars.slice(0, startIdx),
      ...replacement,
      ...chars.slice(pos),
    ];
    return {
      runs: collapseRunChars(nextChars),
      caret: startIdx + replacement.length,
      changed: true,
    };
  }

  return { runs: normalizeRichRuns(runs), caret: pos, changed: false };
}

export function escapeHtml(text: string): string {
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

function collectDomRuns(
  node: Node,
  inheritedStyle: RichStyle,
  out: RichRun[],
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/\u200B/g, '');
    if (text) {
      out.push({ text, style: inheritedStyle });
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') {
    out.push({ text: '\n', style: 'plain' });
    return;
  }
  let nextStyle: RichStyle = inheritedStyle;
  if (tag === 'strong' || tag === 'b') {
    nextStyle = 'bold';
  } else if (tag === 'em' || tag === 'i') {
    nextStyle = 'italic';
  } else if (tag === 'div' || tag === 'p') {
    if (out.length > 0) {
      out.push({ text: '\n', style: 'plain' });
    }
  }
  for (const child of Array.from(el.childNodes)) {
    collectDomRuns(child, nextStyle, out);
  }
}

/**
 * Extract flat mutually-exclusive runs (`plain` | `bold` | `italic`) from a
 * `contentEditable` container (innermost tag wins; never emits bold+italic).
 */
export function domToRichRuns(container: HTMLElement): RichRun[] {
  const out: RichRun[] = [];
  for (const child of Array.from(container.childNodes)) {
    collectDomRuns(child, 'plain', out);
  }
  return normalizeRichRuns(out);
}

/**
 * Serialize a `contentEditable` DOM container back to canonical DB notation
 * (`*text*` = bold, `**text**` = italic).
 */
export function domToCareerRichText(container: HTMLElement): string {
  return serializeRichRuns(domToRichRuns(container));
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
  if (lower.startsWith('networking_resume') || lower === 'in_person') {
    return 'networking_resume';
  }
  if (
    lower.startsWith('targeted_resume') ||
    lower === 'online_ats' ||
    lower === 'general'
  ) {
    return 'targeted_resume';
  }
  if (lower.startsWith('cover_letter')) {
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
