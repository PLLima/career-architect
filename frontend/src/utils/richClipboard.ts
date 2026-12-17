/**
 * Clipboard bridge for Career Database rich text (`*bold*`, `**italic**`).
 *
 * Copy writes three flavours: clean `text/plain` for any app, `text/html`
 * (`<strong>` / `<em>` / `<br>`) for word processors and other web views, and
 * the exact Career Architect notation under {@link CAREER_RICH_MIME} for
 * lossless in-app round trips. Paste reads them back in that order of
 * fidelity, so partly bold/italic text keeps its formatting whether it comes
 * from another Career Database field, a read-only preview, Google Docs,
 * LibreOffice/Word or a web page.
 */
import {
  careerRichTextToHtml,
  normalizeRichRuns,
  serializeRichRuns,
  toRichRuns,
  type RichRun,
  type RichStyle,
} from './careerRichText';

/** Private clipboard flavour carrying exact Career Architect notation. */
export const CAREER_RICH_MIME = 'application/x-career-architect-rich';

type ClipboardReader = Pick<DataTransfer, 'getData'>;
type ClipboardWriter = Pick<DataTransfer, 'setData'>;

const SKIPPED_TAGS = new Set([
  'head',
  'meta',
  'link',
  'noscript',
  'script',
  'style',
  'template',
  'title',
]);
const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'div',
  'dl',
  'dt',
  'figcaption',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tr',
  'ul',
]);
const BOLD_TAGS = new Set(['b', 'strong']);
const ITALIC_TAGS = new Set(['cite', 'dfn', 'em', 'i', 'var']);
const FORMATTING_HINT_RE = /<(?:b|strong|i|em|cite|dfn|var)\b|font-weight|font-style/i;

/** Return the runs covering plain-text offsets `[start, end)`. */
export function sliceRichRuns(runs: RichRun[], start: number, end: number): RichRun[] {
  const sliced: RichRun[] = [];
  let cursor = 0;
  for (const run of runs) {
    const runEnd = cursor + run.text.length;
    if (runEnd > start && cursor < end) {
      sliced.push({
        text: run.text.slice(Math.max(0, start - cursor), Math.min(run.text.length, end - cursor)),
        style: run.style,
      });
    }
    cursor = runEnd;
  }
  return normalizeRichRuns(sliced);
}

/** Read an explicit `font-weight` / `font-style` declaration from inline CSS. */
function readInlineFormat(style: string): { bold?: boolean; italic?: boolean } {
  const result: { bold?: boolean; italic?: boolean } = {};
  const weight = /font-weight\s*:\s*([a-z0-9]+)/i.exec(style)?.[1]?.toLowerCase();
  if (weight) {
    const numeric = Number(weight);
    result.bold = Number.isFinite(numeric)
      ? numeric >= 600
      : weight === 'bold' || weight === 'bolder';
  }
  const fontStyle = /font-style\s*:\s*([a-z]+)/i.exec(style)?.[1]?.toLowerCase();
  if (fontStyle) {
    result.italic = fontStyle === 'italic' || fontStyle === 'oblique';
  }
  return result;
}

/**
 * Resolve an element's flat run style from its parent's: the innermost
 * formatting wins (matching the editor's own DOM model), explicit CSS
 * (`font-weight:normal`, as Google Docs wraps every copy in) switches it off,
 * and an element that is both bold and italic resolves to bold because the
 * Career Database never stores both on the same text.
 */
function resolveElementStyle(el: Element, inherited: RichStyle): RichStyle {
  const tag = el.tagName.toLowerCase();
  const css = readInlineFormat(el.getAttribute('style') ?? '');
  const bold = css.bold ?? (BOLD_TAGS.has(tag) ? true : undefined);
  const italic = css.italic ?? (ITALIC_TAGS.has(tag) ? true : undefined);
  if (bold) {
    return 'bold';
  }
  if (italic) {
    return 'italic';
  }
  if ((bold === false && inherited === 'bold') || (italic === false && inherited === 'italic')) {
    return 'plain';
  }
  return inherited;
}

/**
 * Convert clipboard HTML into flat runs, collapsing source whitespace the way
 * a browser renders it and mapping block elements / `<br>` to line breaks.
 * `DOMParser` documents are inert: no scripts run and no resources load.
 */
export function htmlToRichRuns(html: string): RichRun[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const runs: RichRun[] = [];
  let output = '';

  const append = (text: string, style: RichStyle) => {
    runs.push({ text, style });
    output += text;
  };
  const breakLine = () => {
    if (output && !output.endsWith('\n')) {
      append('\n', 'plain');
    }
  };

  const walk = (node: Node, style: RichStyle) => {
    if (node.nodeType === Node.TEXT_NODE) {
      let text = (node.textContent ?? '')
        .replace(/\u200B/g, '')
        .replace(/[\t\n\r\f ]+/g, ' ')
        .replace(/\u00a0/g, ' ');
      if (!output || output.endsWith('\n') || output.endsWith(' ')) {
        text = text.replace(/^ +/, '');
      }
      if (text) {
        append(text, style);
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (SKIPPED_TAGS.has(tag)) {
      return;
    }
    if (tag === 'br') {
      append('\n', 'plain');
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) {
      breakLine();
    }
    const nextStyle = resolveElementStyle(el, style);
    for (const child of Array.from(el.childNodes)) {
      walk(child, nextStyle);
    }
    if (isBlock) {
      breakLine();
    }
  };
  walk(doc.body, 'plain');

  // Drop spaces that ended up next to line breaks and the outer blank lines.
  const trimmed = runs.map((run, index) => {
    const next = runs[index + 1];
    const atLineEnd = !next || next.text.startsWith('\n');
    return { ...run, text: atLineEnd ? run.text.replace(/ +$/, '') : run.text };
  });
  const normalized = normalizeRichRuns(trimmed);
  if (normalized.length > 0) {
    normalized[0].text = normalized[0].text.replace(/^\n+/, '');
    const last = normalized[normalized.length - 1];
    last.text = last.text.replace(/\n+$/, '');
  }
  return normalizeRichRuns(normalized);
}

/** Parse plain text as Career Architect notation, as the stored value will be. */
export function plainTextToRichRuns(text: string): RichRun[] {
  return toRichRuns(text.replace(/\r\n?/g, '\n'));
}

/**
 * Read the richest available clipboard flavour as runs:
 * Career Architect notation → formatted HTML → plain text.
 */
export function readClipboardRuns(clipboard: ClipboardReader): RichRun[] {
  const notation = clipboard.getData(CAREER_RICH_MIME);
  if (notation) {
    return plainTextToRichRuns(notation);
  }
  const html = clipboard.getData('text/html');
  if (html && FORMATTING_HINT_RE.test(html)) {
    const runs = htmlToRichRuns(html);
    if (runs.length > 0) {
      return runs;
    }
  }
  return plainTextToRichRuns(clipboard.getData('text/plain'));
}

/**
 * Write runs as plain text, HTML and Career Architect notation. Webviews that
 * refuse custom clipboard types (some WebKit builds) still get the first two.
 */
export function writeClipboardRuns(clipboard: ClipboardWriter, runs: RichRun[]): void {
  const notation = serializeRichRuns(runs);
  clipboard.setData('text/plain', runs.map((run) => run.text).join(''));
  clipboard.setData('text/html', careerRichTextToHtml(notation));
  try {
    clipboard.setData(CAREER_RICH_MIME, notation);
  } catch {
    // Custom flavour unsupported here: HTML still round-trips bold/italic.
  }
}
