/** The links in a text that somebody typed or pasted, and what became of each. */
import { type ListedJobs, type QuotedPage, quotedPages, withoutQuotedPages } from './quotedPages';

/** So many links are offered at a time. */
export const MAX_OFFERED_LINKS = 5;

export type LinkState =
  | { phase: 'reading' }
  | { phase: 'read'; page: QuotedPage }
  /** The page is quoted in the field itself. */
  | { phase: 'inText'; page: QuotedPage }
  /** A repository that was imported from GitHub. */
  | { phase: 'imported' }
  | { phase: 'failed'; problem: string };

/** What reads links, and what it knows about each, by its address. */
export interface LinkReader {
  states: ReadonlyMap<string, LinkState>;
  read: (url: string) => void;
  /** Ends the reading, and leaves everything as it was. */
  stop: (url: string) => void;
  /** Takes the text of the page away again. */
  remove?: (url: string) => void;
}

export interface LinkRow {
  url: string;
  /** Missing for a link that nobody had read yet. */
  state?: LinkState;
  /** The `owner/name` of a repository on GitHub, where it can be imported. */
  repository?: string;
  /** Whether the link still stands in the text. */
  isTyped: boolean;
}

const LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`\\^{}|]+/gi;
/** What a sentence or Markdown puts behind a link. */
const AFTER_LINK = '.,;:!?*…»)]';
const OPENING: Readonly<Record<string, string>> = { ')': '(', ']': '[' };

const timesIn = (text: string, character: string): number => text.split(character).length - 1;

function withoutSentence(match: string): string {
  let link = match.split('](', 1)[0];
  while (link && AFTER_LINK.includes(link[link.length - 1])) {
    const last = link[link.length - 1];
    // A bracket that the link itself opened belongs to it.
    if (OPENING[last] && timesIn(link, OPENING[last]) >= timesIn(link, last)) {
      break;
    }
    link = link.slice(0, -1);
  }
  return link;
}

function hasHost(link: string): boolean {
  try {
    return Boolean(new URL(link).hostname);
  } catch {
    return false;
  }
}

/** The links somebody wrote in `text`, each once, as they were written. */
export function linksIn(text: string): string[] {
  const links = [...withoutQuotedPages(text).matchAll(LINK_RE)]
    .map(([match]) => withoutSentence(match))
    .map((link) => (/^www\./i.test(link) ? `https://${link}` : link))
    .filter(hasHost);
  return [...new Set(links)];
}

/** Pages of GitHub that look like the page of an owner. */
const NO_OWNER =
  /^(?:about|collections|enterprise|explore|features|login|marketplace|orgs|settings|sponsors|topics|users)$/i;

/** The `owner/name` of a link to a repository on GitHub, not to something inside it. */
export function repositoryOf(link: string): string | undefined {
  const { hostname, pathname } = new URL(link);
  const [owner, name, ...rest] = pathname.split('/').filter(Boolean);
  const isRepository =
    /^(?:www\.)?github\.com$/i.test(hostname) && name && rest.length === 0 && !NO_OWNER.test(owner);
  return isRepository ? `${owner}/${name.replace(/\.git$/i, '')}` : undefined;
}

/**
 * The links to show for `text`: those in it, at most five that nobody had read, and those that
 * were read and taken out of it since. `waiting` counts the links that are offered later.
 */
export function linkRows(
  text: string,
  states: LinkReader['states'],
  { importsRepositories = false } = {},
): { rows: LinkRow[]; waiting: number } {
  const typed = linksIn(text);
  // Such as the posting of an application, which was read when its first document was written.
  const inText = new Map<string, LinkState>(
    quotedPages(text).map((page) => [page.url, { phase: 'inText', page }]),
  );
  const rows = [
    ...typed.map((url) => ({ url, state: inText.get(url) ?? states.get(url), isTyped: true })),
    ...[...states]
      .filter(([url, { phase }]) => phase !== 'failed' && !typed.includes(url))
      .map(([url, state]) => ({ url, state, isTyped: false })),
  ].map((row) => ({
    ...row,
    repository: importsRepositories && !row.state ? repositoryOf(row.url) : undefined,
  }));
  const offered = rows.filter(({ state }) => !state).slice(0, MAX_OFFERED_LINKS);
  const shown = rows.filter((row) => row.state || offered.includes(row));
  return { rows: shown, waiting: rows.length - shown.length };
}

export const countOfJobs = (count: number): string =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'job' : 'jobs'}`;

/** Said where the posting of one job is needed and the page is a list of them. */
export const listInsteadOfPosting = ({ read, total = read }: ListedJobs): string =>
  `This page is a list of ${countOfJobs(total)}, not the posting of one, ` +
  'so it is not used. Paste the link of the job itself.';

/** What a document or a form waits for while a page is being read. */
export const READING_A_LINK = 'Waiting for the page of a link…';

/** Whether a page is being read, which is worth waiting for. */
export const isReadingLink = ({ states }: LinkReader): boolean =>
  [...states.values()].some(({ phase }) => phase === 'reading');

/** Said when a document is about to be written without the page of a link. */
export function unreadLinksHint({ rows, waiting }: ReturnType<typeof linkRows>): string {
  const count = rows.filter(({ state }) => !state || state.phase === 'failed').length + waiting;
  if (count === 0) {
    return '';
  }
  return count === 1
    ? '1 link was not read, so only its address is used.'
    : `${count} links were not read, so only their addresses are used.`;
}
