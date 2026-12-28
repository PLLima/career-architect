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
  /** Set for a page that does not look like a job posting, nor like a list of them. */
  hasNoPosting?: true;
  /** Set for a list of jobs, one on each line of `text`. */
  jobs?: ListedJobs;
}

export interface ListedJobs {
  read: number;
  /** How many the site has; missing when it does not say. */
  total?: number;
  /** Whether every one was read. */
  isWhole: boolean;
  /** Set when the link has filters that the site did not use for this list. */
  isUnfiltered?: true;
}

const PAGE_RE = new RegExp(
  [
    /^\[Page: (?:(.*), )?(https?:\/\/\S+)\]\n/,
    /(?:\[Read at: (https?:\/\/\S+)\]\n)?/,
    /(\[No job posting was recognized\]\n)?/,
    /(?:\[List of (?:([\d,]+) )?jobs?, (?:all|the first ([\d,]+)) read\]\n)?/,
    /(\[The filters of the link were not used\]\n)?/,
    /([\s\S]*?)(\n\[The page goes on\])?\n\[End of page\]$/,
  ]
    .map(({ source }) => source)
    .join(''),
  'gm',
);

const toNumber = (text?: string): number | undefined =>
  text === undefined ? undefined : Number(text.replaceAll(',', ''));

/** What the mark of a list says; a page that is no list has neither number. */
function listedJobs(
  total: number | undefined,
  first: number | undefined,
  isUnfiltered: boolean,
): ListedJobs | undefined {
  const read = first ?? total;
  return read === undefined
    ? undefined
    : {
        read,
        ...(total !== undefined && { total }),
        isWhole: first === undefined,
        ...(isUnfiltered && { isUnfiltered }),
      };
}

/** The pages quoted in `text`, in their order. */
export function quotedPages(text: string): QuotedPage[] {
  return [...text.matchAll(PAGE_RE)].map(
    ([, title = '', url, readAt, noPosting, total, first, unfiltered, quoted, cut]) => ({
      url,
      title,
      text: quoted,
      isCut: Boolean(cut),
      ...(readAt && { readAt }),
      ...(noPosting && { hasNoPosting: true as const }),
      ...((total || first) && {
        jobs: listedJobs(toNumber(total), toNumber(first), Boolean(unfiltered)),
      }),
    }),
  );
}

/** What somebody wrote around the pages quoted in `text`. */
export const withoutQuotedPages = (text: string): string => text.replace(PAGE_RE, '');
