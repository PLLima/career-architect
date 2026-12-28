/**
 * The text of a web page between two marks, as `src/utils/quoted_page.py` writes it into what
 * a model reads. Both sides are tested with the same examples in `tests/page_examples.json`.
 */

export interface QuotedPage {
  /** The address as it was pasted. */
  url: string;
  title: string;
  text: string;
  /** Whether the page goes on after `text`. */
  isCut: boolean;
  /** Where `text` was read, when that is not `url` but the page that it is about. */
  readAt?: string;
}

const PAGE_RE = new RegExp(
  [
    /^\[Page: (?:(.*), )?(https?:\/\/\S+)\]\n/,
    /(?:\[Read at: (https?:\/\/\S+)\]\n)?/,
    /([\s\S]*?)(\n\[The page goes on\])?\n\[End of page\]$/,
  ]
    .map(({ source }) => source)
    .join(''),
  'gm',
);

/** The pages quoted in `text`, in their order. */
export function quotedPages(text: string): QuotedPage[] {
  return [...text.matchAll(PAGE_RE)].map(
    ([, title = '', url, readAt, quoted, cut]) => ({
      url,
      title,
      text: quoted,
      isCut: Boolean(cut),
      ...(readAt && { readAt }),
    }),
  );
}

/** What somebody wrote around the pages quoted in `text`. */
export const withoutQuotedPages = (text: string): string => text.replace(PAGE_RE, '');
