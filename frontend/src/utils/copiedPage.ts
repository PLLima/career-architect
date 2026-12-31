/** A page that somebody copied in their browser. It is never shown, only read by the service. */
import type { SearchSite } from '../api/digestTypes';

export interface PageText {
  /** Its structure, which has the links. */
  html: string;
  text: string;
}

/** What the service reads of a page at most. */
export const MAX_PAGE_BYTES = 5_000_000;

const isTooLarge = (text: string): boolean =>
  // No character takes more than three bytes for each unit of its length.
  text.length > MAX_PAGE_BYTES / 3 && new Blob([text]).size > MAX_PAGE_BYTES;

/** Why no jobs can be read from what was pasted. */
export function findPageError({ html, text }: PageText): string | undefined {
  if (!html.trim() && !text.trim()) {
    return 'There is no text in what you pasted. Copy the page again, and then paste it here.';
  }
  if (!html.trim()) {
    return 'This is only text, without the links of the jobs. Copy the page itself in your browser, and then paste it here.';
  }
  return isTooLarge(html) || isTooLarge(text)
    ? 'This page is larger than 5 MB. Copy only the part with the list of jobs.'
    : undefined;
}

/** What a paste holds of a page. */
export const pageIn = (data: Pick<DataTransfer, 'getData'>): PageText => ({
  html: data.getData('text/html'),
  text: data.getData('text/plain'),
});

/** The part of a name before a country that belongs to nobody: "co.uk", "gouv.fr". */
const SHARED_ENDING = /^(ac|co|com|edu|go|gob|gouv|gov|govt|gv|ne|net|nhs|or|org)$/;

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** "network.example" of "fr.network.example", and "jobs.co.uk" of "www.jobs.co.uk". */
const domainOf = (host: string): string => {
  const parts = host.split('.');
  const isShared = parts.at(-1)?.length === 2 && SHARED_ENDING.test(parts.at(-2) ?? '');
  return parts.slice(isShared ? -3 : -2).join('.');
};

/** The key of the site that most links of a page lead to, or "". */
export function siteOf(
  html: string,
  sites: readonly Pick<SearchSite, 'key' | 'url' | 'searches'>[],
): string {
  const links = new Map<string, number>();
  const add = (name: string) => links.set(name, (links.get(name) ?? 0) + 1);
  for (const [, host] of html.matchAll(/https?:\/\/(?:www\.)?([a-z0-9.-]+)/gi)) {
    const name = host.toLowerCase();
    // Apart from each other, because a site can have the same name as its domain.
    add(`host ${name}`);
    add(`domain ${domainOf(name)}`);
  }
  const counted = sites.map(({ key, url, searches }) => {
    const hosts = [...new Set([url, ...searches.map((search) => search.url)].map(hostOf))];
    const most = (kind: string, names: string[]) =>
      Math.max(0, ...names.filter(Boolean).map((name) => links.get(`${kind} ${name}`) ?? 0));
    return { key, inDomain: most('domain', hosts.map(domainOf)), onHost: most('host', hosts) };
  });
  // Several sites can share a domain, one for each country.
  counted.sort((one, other) => other.inDomain - one.inDomain || other.onHost - one.onHost);
  return counted.length > 0 && counted[0].inDomain > 0 ? counted[0].key : '';
}
