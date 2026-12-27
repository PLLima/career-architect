import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StartingResume } from '../api/types';
import { createMockApi } from '../test/mockStudioApi';
import { useStartingResumes } from './useStartingResumes';

const RESUME = { id: 'r-1', role: 'Engineer' } as StartingResume;
const POSITION = { role: ' Engineer ', company: '', country: '' };

function setup(wanted = true) {
  const api = createMockApi();
  const read = vi.spyOn(api, 'fetchStartingResumes').mockResolvedValue({ resumes: [RESUME] });
  const initialProps = { wanted, isBusy: false, role: POSITION.role };
  const hook = renderHook(
    (props: typeof initialProps) =>
      useStartingResumes(api, props.wanted, props.isBusy, { ...POSITION, role: props.role }),
    { initialProps },
  );
  return { read, initialProps, ...hook };
}

describe('useStartingResumes', () => {
  afterEach(() => vi.useRealTimers());

  it('reads them when they are wanted, and forgets them when they are not', async () => {
    const { read, result, rerender, initialProps } = setup(false);
    expect(read).not.toHaveBeenCalled();
    rerender({ ...initialProps, wanted: true });
    await waitFor(() => expect(result.current).toEqual([RESUME]));
    expect(read.mock.calls[0][0]).toEqual({ role: 'Engineer', company: '', country: '' });
    rerender({ ...initialProps, wanted: false });
    expect(result.current).toEqual([]);
  });

  it('waits until typing rests, and asks once', async () => {
    vi.useFakeTimers();
    const { read, rerender, initialProps } = setup();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(read).toHaveBeenCalledTimes(1);
    for (const role of ['D', 'Da', 'Dat', 'Data']) {
      rerender({ ...initialProps, role });
      await act(() => vi.advanceTimersByTimeAsync(100));
    }
    expect(read).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls[1][0].role).toBe('Data');
  });

  it('keeps the last ones when they cannot be read, and ignores a late answer', async () => {
    const { read, result, rerender, initialProps } = setup();
    await waitFor(() => expect(result.current).toEqual([RESUME]));
    read.mockRejectedValueOnce(new Error('offline'));
    rerender({ ...initialProps, isBusy: true });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(result.current).toEqual([RESUME]);

    let answer = () => {};
    read.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ resumes: [] }))),
    );
    rerender({ ...initialProps, isBusy: false });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    rerender({ ...initialProps, isBusy: true });
    await act(async () => answer());
    expect(result.current).toEqual([RESUME]);
  });
});
