/**
 * The text of a web page between two marks, as `src/utils/quoted_page.py` writes it into what
 * a model reads. Both sides are tested with the same examples in `tests/page_examples.json`.
 */

export interface QuotedPage {
  /** The address as it was pasted. */
  url: string;
  title: string;
  text: string;
}

const PAGE_RE = /^\[Page: (?:(.*), )?(https?:\/\/\S+)\]\n([\s\S]*?)\n\[End of page\]$/gm;

/** The pages quoted in `text`, in their order. */
export function quotedPages(text: string): QuotedPage[] {
  return [...text.matchAll(PAGE_RE)].map(([, title = '', url, quoted]) => ({
    url,
    title,
    text: quoted,
  }));
}

/** What somebody wrote around the pages quoted in `text`. */
export const withoutQuotedPages = (text: string): string => text.replace(PAGE_RE, '');
