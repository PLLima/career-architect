import { act, renderHook, waitFor } from '@testing-library/react';
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, StudioApiClient } from '../api/client';
import type { Digest, LookEvent } from '../api/digestTypes';
import { makeDigest, makeFoundJob, makeProgress } from '../test/digest';
import * as announcements from '../utils/announce';
import * as days from '../utils/days';
import { useJobDigest } from './useJobDigest';

/** A look that says what a test has it say, and ends when the test lets it. */
function lookOf(api: StudioApiClient) {
  const sender: {
    say: (event: LookEvent) => void;
    end: () => void;
    breakOff: (err: unknown) => void;
  } = { say: vi.fn(), end: vi.fn(), breakOff: vi.fn() };
  const spy = vi.spyOn(api, 'streamJobLook').mockImplementation(
    (_goesOn, onEvent, signal) =>
      new Promise<void>((resolve, reject) => {
        sender.say = onEvent;
        sender.end = resolve;
        sender.breakOff = reject;
        signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  return { spy, sender };
}

describe('useJobDigest', () => {
  let api: StudioApiClient;
  let fetchDigest: MockInstance<StudioApiClient['fetchDigest']>;
  const due = makeDigest({ look: { is_due: true } });

  beforeEach(() => {
    api = new StudioApiClient('');
    fetchDigest = vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest());
  });
  afterEach(() => vi.useRealTimers());

  const open = (isOpen = true) =>
    renderHook(({ shown }) => useJobDigest(api, shown), { initialProps: { shown: isOpen } });

  it('asks for nothing before the view is opened', async () => {
    const { spy } = lookOf(api);
    const { result, rerender } = open(false);
    expect(fetchDigest).not.toHaveBeenCalled();
    rerender({ shown: true });
    await waitFor(() => expect(result.current.digest).toEqual(makeDigest()));
    expect(spy).not.toHaveBeenCalled();
  });

  it.each([
    ['the very first time', makeDigest({ look: { is_due: true, state: 'never' } })],
    [
      'when the switch is off',
      makeDigest({ look: { is_due: true, starts_by_itself: false } }),
    ],
    ['when today had its look', makeDigest()],
  ])('starts no look by itself %s', async (_when, digest: Digest) => {
    const { spy } = lookOf(api);
    fetchDigest.mockResolvedValue(digest);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).toEqual(digest));
    expect(spy).not.toHaveBeenCalled();
  });

  it('looks at the first opening of a day, and goes on when the view is left', async () => {
    const { spy, sender } = lookOf(api);
    const announce = vi.spyOn(announcements, 'announce');
    fetchDigest.mockResolvedValue(due);
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.look.isAutomatic).toBe(true));
    expect(spy).toHaveBeenCalledExactlyOnceWith(false, expect.anything(), expect.anything());
    act(() => sender.say(makeProgress({ done: 2 })));
    expect(result.current.look.progress).toMatchObject({ done: 2, total: 4 });

    rerender({ shown: false });
    const found = makeDigest({
      jobs: Array.from({ length: 7 }, (_, index) => makeFoundJob({ id: `j-${index}`, is_new: true })),
    });
    await act(async () => {
      sender.say({ event: 'done', data: { digest: found } });
      sender.end();
    });
    expect(result.current.digest).toEqual(found);
    expect(result.current.look).toEqual({
      isRunning: false,
      isAutomatic: false,
      progress: null,
      error: '',
    });
    expect(announce).toHaveBeenCalledWith('The look for jobs is done: 7 new jobs today.');
  });

  it('looks once, however often it is asked while it looks', async () => {
    const { spy } = lookOf(api);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    act(() => {
      void result.current.start(true);
      void result.current.start(false);
    });
    expect(spy).toHaveBeenCalledExactlyOnceWith(true, expect.anything(), expect.anything());
  });

  it('stops a look, keeps what it found and says nothing went wrong', async () => {
    lookOf(api);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    act(() => void result.current.start(false));
    fetchDigest.mockResolvedValue(makeDigest({ look: { state: 'unfinished' } }));
    act(() => result.current.stop());
    await waitFor(() => expect(result.current.digest?.look.state).toBe('unfinished'));
    expect(result.current.look).toMatchObject({ isRunning: false, error: '' });
  });

  const early = 'The look for jobs ended too early. What was found so far is kept.';
  it.each([
    [
      'the service says why',
      (sender: ReturnType<typeof lookOf>['sender']) => {
        sender.say({ event: 'error', data: { message: 'The internet cannot be reached.' } });
        sender.end();
      },
      'The internet cannot be reached.',
    ],
    ['the answer just ends', (sender: ReturnType<typeof lookOf>['sender']) => sender.end(), early],
    [
      'the connection breaks off',
      (sender: ReturnType<typeof lookOf>['sender']) => sender.breakOff(new TypeError('network')),
      early,
    ],
    [
      'it is refused',
      (sender: ReturnType<typeof lookOf>['sender']) =>
        sender.breakOff(new ApiError('A look for jobs is already under way.', 409)),
      'A look for jobs is already under way.',
    ],
  ])('says why a look ended when %s', async (_when, end, message) => {
    const { sender } = lookOf(api);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    act(() => void result.current.start(false));
    await act(async () => end(sender));
    await waitFor(() => expect(result.current.look.error).toBe(message));
    expect(fetchDigest).toHaveBeenCalledTimes(2);
  });

  it('shows the jobs of the lists while their texts are still being read', async () => {
    const { sender } = lookOf(api);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    act(() => void result.current.start(false));
    act(() => sender.say(makeProgress({ done: 4 })));
    expect(fetchDigest).toHaveBeenCalledTimes(1);
    const early = makeFoundJob({ id: 'early' });
    fetchDigest.mockResolvedValueOnce(makeDigest({ jobs: [early], look: { state: 'running' } }));
    act(() => sender.say(makeProgress({ phase: 'texts', done: 0 })));
    act(() => sender.say(makeProgress({ phase: 'texts', done: 1 })));
    await waitFor(() => expect(result.current.digest?.jobs).toEqual([early]));
    expect(fetchDigest).toHaveBeenCalledTimes(2);
    // How the look stands is told by its progress, and not by what was stored in the middle.
    expect(result.current.digest?.look.state).toBe('finished');
    expect(result.current.isElsewhere).toBe(false);
  });

  it.each([
    ['fails', () => Promise.reject(new Error('No connection.'))],
    ['comes after the end', () => new Promise<Digest>(() => undefined)],
  ])('ends well when asking for these jobs %s', async (_how, answer) => {
    const { sender } = lookOf(api);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    act(() => void result.current.start(false));
    fetchDigest.mockImplementationOnce(answer);
    await act(async () => sender.say(makeProgress({ phase: 'texts' })));
    const found = makeDigest({ jobs: [makeFoundJob({ id: 'late' })] });
    await act(async () => {
      sender.say({ event: 'done', data: { digest: found } });
      sender.end();
    });
    expect(result.current.digest).toEqual(found);
    expect(result.current.loadError).toBe('');
    expect(result.current.look).toMatchObject({ isRunning: false, error: '' });
  });

  it('says why it could not be loaded, until it can', async () => {
    fetchDigest.mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503));
    const { result } = open();
    await waitFor(() => expect(result.current.loadError).toBe('The database cannot be reached.'));
    expect(result.current.digest).toBeNull();
    await act(async () => void (await result.current.load()));
    expect(result.current.loadError).toBe('');
    expect(result.current.digest).toEqual(makeDigest());
  });

  it('follows a look of another window until it ends', async () => {
    vi.useFakeTimers();
    fetchDigest.mockResolvedValue(makeDigest({ look: { state: 'running' } }));
    const { result } = open();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.isElsewhere).toBe(true);
    fetchDigest.mockResolvedValue(makeDigest());
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(result.current.isElsewhere).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(fetchDigest).toHaveBeenCalledTimes(2);
  });

  it('asks again when somebody comes back on another day, and only then', async () => {
    const today = vi.spyOn(days, 'today').mockReturnValue('2026-12-24');
    const { spy } = lookOf(api);
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(fetchDigest).toHaveBeenCalledTimes(1);
    today.mockReturnValue('2026-12-25');
    fetchDigest.mockResolvedValue(due);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    today.mockRestore();
  });

  it('never takes a change back with an answer that is older', async () => {
    const { result } = open();
    await waitFor(() => expect(result.current.digest).not.toBeNull());
    let answer: (digest: Digest) => void = vi.fn();
    fetchDigest.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    let loading: Promise<unknown> = Promise.resolve();
    act(() => {
      loading = result.current.load();
      result.current.replaceJob('j-1', { decision: 'saved' });
      result.current.replaceJob('unknown', { decision: 'saved' });
    });
    await act(async () => {
      answer(makeDigest());
      await loading;
    });
    expect(result.current.digest?.jobs).toEqual([makeFoundJob({ decision: 'saved' })]);
  });
});
