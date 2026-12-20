import DOMPurify from 'dompurify';
import { marked } from 'marked';

/** Hosts whose images the preview loads once asked: the generated README's badges. */
export const README_IMAGE_HOSTS: readonly string[] = ['img.shields.io'];

/** Roughly what GitHub keeps of a README's HTML: no scripts, styles, forms, frames or media. */
const ALLOWED_TAGS = [
  'a', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'input', 'ins', 'kbd', 'li', 'ol',
  'p', 'pre', 's', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'ul',
];
const ALLOWED_ATTR = [
  'align', 'alt', 'checked', 'colspan', 'disabled', 'height', 'href', 'open', 'rowspan',
  'src', 'start', 'title', 'type', 'width',
];

/** The host of an `https` address, or null for anything else. */
function httpsHost(address: string): string | null {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' ? url.hostname : null;
  } catch {
    return null;
  }
}

export interface ReadmePreview {
  /** The rendered README, in a document that loads nothing. */
  nodes: Node[];
  /** Images that load once asked, from `README_IMAGE_HOSTS`. */
  loadableImages: number;
  /** Images from other places, shown as their text. */
  otherImages: number;
}

/**
 * The README roughly as GitHub shows it, safe to put in the page. Markdown
 * and the README's own HTML are reduced to an allowlist; links open only when
 * they lead to a web page or an email address, and no image is fetched until
 * `loadImages` is set, and then only from `README_IMAGE_HOSTS`. Other images
 * show their alternative text, so nothing reaches another site unasked.
 */
export function renderReadmePreview(markdown: string, loadImages: boolean): ReadmePreview {
  const html = marked.parse(markdown, { gfm: true, async: false });
  const clean = DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false });
  // A parsed document runs no script and fetches no image.
  const doc = new DOMParser().parseFromString(`<body>${clean}</body>`, 'text/html');

  for (const link of doc.querySelectorAll('a')) {
    const href = link.getAttribute('href') ?? '';
    if (/^(https?:|mailto:)/i.test(href)) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noreferrer noopener');
    } else {
      // Paths inside the repository and page anchors have nowhere to go here.
      link.removeAttribute('href');
    }
  }
  for (const box of doc.querySelectorAll('input')) {
    if (box.getAttribute('type') === 'checkbox') {
      box.setAttribute('disabled', '');
    } else {
      box.remove();
    }
  }

  let loadableImages = 0;
  let otherImages = 0;
  for (const image of doc.querySelectorAll('img')) {
    const host = httpsHost(image.getAttribute('src') ?? '');
    const loadable = host !== null && README_IMAGE_HOSTS.includes(host);
    if (loadable) {
      loadableImages += 1;
    } else {
      otherImages += 1;
    }
    if (loadable && loadImages) {
      image.setAttribute('referrerpolicy', 'no-referrer');
      continue;
    }
    const placeholder = doc.createElement('span');
    placeholder.className = 'readme-image';
    placeholder.textContent = image.getAttribute('alt')?.trim() || 'Image';
    image.replaceWith(placeholder);
  }

  return { nodes: [...doc.body.childNodes], loadableImages, otherImages };
}
