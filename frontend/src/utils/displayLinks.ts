const HTTP_URL_RE = /^https?:\/\//i;
const MAX_LINK_LABEL_CHARS = 42;

/** True when `raw` is an absolute `http://` or `https://` URL. */
export function isHttpUrl(raw: string | null | undefined): boolean {
  return HTTP_URL_RE.test((raw ?? '').trim());
}

/**
 * Normalize a stored contact/link value into a clickable absolute URL.
 * Bare domains such as `pllima.com` are upgraded to `https://pllima.com`.
 */
export function normalizeDisplayHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  return isHttpUrl(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Build a short, human-readable link label: drops the protocol and `www.`,
 * and collapses long paths to `host/…/last-segment` so long CDN URLs read
 * like the other compact contact links.
 */
export function compactLinkLabel(raw: string): string {
  const stripped = raw
    .trim()
    .replace(HTTP_URL_RE, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '');
  if (stripped.length <= MAX_LINK_LABEL_CHARS) {
    return stripped;
  }
  const [host, ...segments] = stripped.split('/');
  const last = segments.filter(Boolean).pop() ?? '';
  if (!last || segments.length < 2) {
    return stripped;
  }
  return `${host}/…/${last}`;
}
