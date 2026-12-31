import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { vi } from 'vitest';
import type { Digest, DigestSearches, DigestSources } from '../api/digestTypes';
import { DigestView } from '../components/digest/DigestView';
import { useJobDigest } from '../hooks/useJobDigest';
import { makeDigest, makeFoundJobDetails, makeSearches, makeSources } from './digest';
import { createMockApi } from './mockStudioApi';

interface RenderOptions {
  isStudioBusy?: boolean;
  /** The lists of employers and job sites, and the sites to open yourself. */
  lists?: DigestSources;
  searches?: DigestSearches;
  /** A kept form can have it open where the lists are. */
  isInLists?: boolean;
}

/** The Job Digest, open, with a service that answers with `digest`. */
export async function renderDigest(
  digest: Digest = makeDigest(),
  {
    isStudioBusy = false,
    lists = makeSources(),
    searches = makeSearches(),
    isInLists = false,
  }: RenderOptions = {},
) {
  const api = createMockApi();
  const fetchDigest = vi.spyOn(api, 'fetchDigest').mockResolvedValue(digest);
  vi.spyOn(api, 'fetchFoundJob').mockResolvedValue(makeFoundJobDetails());
  vi.spyOn(api, 'fetchDigestSources').mockResolvedValue(lists);
  vi.spyOn(api, 'fetchDigestSearches').mockResolvedValue(searches);
  const handlers = {
    onWriteResume: vi.fn(),
    onOpenApplication: vi.fn(),
    onApplicationAdded: vi.fn(),
  };
  const OpenView = () => {
    const jobDigest = useJobDigest(api, true);
    return createElement(DigestView, { api, jobDigest, isStudioBusy, ...handlers });
  };
  const view = render(createElement(OpenView));
  await (isInLists
    ? screen.findByRole('heading', { name: 'Where and When to Look', hidden: true })
    : screen.findByRole('region', { name: 'Look for jobs' }));
  return { api, fetchDigest, ...handlers, ...view };
}
