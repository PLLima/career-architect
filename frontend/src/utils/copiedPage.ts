/** A page that somebody copied in their browser. It is never shown, only read by the service. */
import type { PreparedSearch } from '../api/digestTypes';

export interface PageText {
  /** Its structure, which has the links. */
  html: string;
  text: string;
}

/** What a paste holds of a page. */
export const pageIn = (data: Pick<DataTransfer, 'getData'>): PageText => ({
  html: data.getData('text/html'),
  text: data.getData('text/plain'),
});

/** "linkedin.com" of "https://www.linkedin.com/jobs/search". */
const domainOf = (url: string): string => {
  try {
    return new URL(url).hostname.split('.').slice(-2).join('.');
  } catch {
    return '';
  }
};

/** The site most links of a page lead to, among those with prepared searches, or "". */
export function siteOf(html: string, searches: readonly PreparedSearch[]): string {
  const domains = new Map(searches.map(({ site, url }) => [site, domainOf(url)]));
  const counted = [...domains]
    .map(([site, domain]) => ({ site, links: domain ? html.split(`${domain}/`).length - 1 : 0 }))
    .sort((one, other) => other.links - one.links);
  return counted.length > 0 && counted[0].links > 0 ? counted[0].site : '';
}
