import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReadLinkResponse } from '../api/types';
import { errorMessage } from '../utils/errorMessage';
import {
  type LinkReader,
  type LinkState,
  READING_A_LINK,
  isReadingLink,
  listInsteadOfPosting,
} from '../utils/pastedLinks';
import { quotedPages } from '../utils/quotedPages';
import { appendContextBlock } from '../utils/studioRequests';
import type { AttachmentList } from './useAttachmentList';

export type ReadLink = (url: string, signal: AbortSignal) => Promise<ReadLinkResponse>;

/**
 * Reads the links that somebody asks for, also several at once, and hands each page to
 * `onRead`, which throws an error that says why when it has no use for a page. A reading that is
 * stopped, or whose view closes, changes nothing. A new value of `work`, what the pages are read
 * for, ends every reading as well.
 */
export function useLinkReader(
  readLink: ReadLink,
  onRead: (page: ReadLinkResponse) => void,
  work?: unknown,
): LinkReader {
  const [states, setStates] = useState<LinkReader['states']>(new Map());
  const requests = useRef(new Map<string, AbortController>());

  useEffect(() => {
    const running = requests.current;
    return () => running.forEach((request) => request.abort());
  }, [work]);

  const setState = (url: string, state?: LinkState) =>
    setStates((prev) => {
      const next = new Map(prev);
      if (state) {
        next.set(url, state);
      } else {
        next.delete(url);
      }
      return next;
    });

  const read = async (url: string) => {
    const request = new AbortController();
    requests.current.set(url, request);
    setState(url, { phase: 'reading' });
    let failure: LinkState | undefined;
    try {
      const page = await readLink(url, request.signal);
      if (!request.signal.aborted) {
        onRead(page);
      }
    } catch (err) {
      if (!request.signal.aborted) {
        failure = { phase: 'failed', problem: errorMessage(err, 'The page could not be read.') };
      }
    }
    // Stopped and asked for again: the later request decides.
    if (requests.current.get(url) === request) {
      requests.current.delete(url);
      setState(url, failure);
    }
  };

  return {
    states,
    read: (url) => void read(url),
    stop: (url) => requests.current.get(url)?.abort(),
  };
}

/** The same, with the text of each page attached to `list`, next to the files. */
export function useAttachedLinks(
  list: AttachmentList,
  readLink: ReadLink,
  phase: 'attached' | 'processed',
): LinkReader {
  const { items } = list;
  const reader = useLinkReader(readLink, (page) => list.addPage(page, phase), list.clearings);
  const states = useMemo(() => {
    const attached = items
      .flatMap(({ link, result = '' }) => (link ? quotedPages(result) : []))
      .map((page): [string, LinkState] => [page.url, { phase: 'read', page }]);
    return new Map([...reader.states, ...attached]);
  }, [items, reader.states]);

  return {
    ...reader,
    states,
    remove: (url) => {
      for (const { id, link } of items) {
        if (link === url) {
          list.remove(id);
        }
      }
    },
  };
}

/**
 * The same for a form with the text of a job posting: each page is written below that text,
 * except for one that lists several jobs. The form waits while one is read, and says so.
 */
export function usePostingLinks(
  readLink: ReadLink,
  edit: (change: (now: { description: string }) => { description: string }) => void,
): { links: LinkReader; waitsFor?: string } {
  const links = useLinkReader(readLink, ({ quote }) => {
    const [page] = quotedPages(quote);
    if (page?.jobs) {
      throw new Error(listInsteadOfPosting(page.jobs));
    }
    edit(({ description }) => ({ description: appendContextBlock(description, quote) }));
  });
  return { links, waitsFor: isReadingLink(links) ? READING_A_LINK : undefined };
}
