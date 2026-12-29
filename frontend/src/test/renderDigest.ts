import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { vi } from 'vitest';
import type { Digest } from '../api/digestTypes';
import { DigestView } from '../components/digest/DigestView';
import { useJobDigest } from '../hooks/useJobDigest';
import { makeDigest } from './digest';
import { createMockApi } from './mockStudioApi';

/** The Job Digest, open, with a service that answers with `digest`. */
export async function renderDigest(digest: Digest = makeDigest(), { isStudioBusy = false } = {}) {
  const api = createMockApi();
  const fetchDigest = vi.spyOn(api, 'fetchDigest').mockResolvedValue(digest);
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
  await screen.findByRole('region', { name: 'Look for jobs' });
  return { api, fetchDigest, ...handlers, ...view };
}
