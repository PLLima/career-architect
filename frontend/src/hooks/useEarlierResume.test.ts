import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EarlierResume } from '../api/types';
import { createMockApi } from '../test/mockStudioApi';
import { useEarlierResume } from './useEarlierResume';

const RESUME: EarlierResume = {
  saved_at: '2026-12-23T12:00:00+00:00',
  entries: [{ section: 'projects', title: 'Chess Engine' }],
  removed: [],
  added: [],
  summary_languages: ['en'],
  summary_kept: true,
};

function setup(wanted = true) {
  const api = createMockApi();
  const read = vi.spyOn(api, 'fetchEarlierResume').mockResolvedValue(RESUME);
  const hook = renderHook(
    (props: { wanted: boolean; isBusy: boolean }) =>
      useEarlierResume(api, props.wanted, props.isBusy),
    { initialProps: { wanted, isBusy: false } },
  );
  return { read, ...hook };
}

describe('useEarlierResume', () => {
  it('reads the last resume when it is wanted, and again once a run ends', async () => {
    const { read, result, rerender } = setup(false);
    expect(read).not.toHaveBeenCalled();

    rerender({ wanted: true, isBusy: false });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', resume: RESUME }));

    rerender({ wanted: true, isBusy: true });
    expect(result.current.resume).toEqual(RESUME);

    const later = { ...RESUME, saved_at: '2026-12-24T12:00:00+00:00' };
    read.mockResolvedValue(later);
    rerender({ wanted: true, isBusy: false });
    // The choice stays on the screen until the newer answer is there.
    expect(result.current.resume).toEqual(RESUME);
    await waitFor(() => expect(result.current.resume).toEqual(later));
  });

  it('forgets the last answer once the form is left, because the entries may change', async () => {
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ wanted: false, isBusy: false });
    expect(result.current).toEqual({ status: 'loading', resume: null });
  });

  it('has no resume to keep when it names no entry, or cannot be read', async () => {
    const { read, result, rerender } = setup(false);
    read.mockResolvedValueOnce({ ...RESUME, entries: [] });
    rerender({ wanted: true, isBusy: false });
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', resume: null }));

    rerender({ wanted: false, isBusy: false });
    read.mockRejectedValueOnce(new Error('MongoDB is offline'));
    rerender({ wanted: true, isBusy: false });
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', resume: null }));
  });

  it.each(['answer', 'failure'])('ignores an %s that comes after the form was left', async (kind) => {
    const { read, result, rerender } = setup(false);
    let settle = () => {};
    read.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          settle = () => (kind === 'answer' ? resolve(RESUME) : reject(new Error('late')));
        }),
    );
    rerender({ wanted: true, isBusy: false });
    rerender({ wanted: false, isBusy: false });
    await act(async () => settle());
    expect(result.current).toEqual({ status: 'loading', resume: null });
  });
});
