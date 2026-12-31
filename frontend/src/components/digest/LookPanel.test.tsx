import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LookEvent } from '../../api/digestTypes';
import { accessibilityProblems } from '../../test/axe';
import { makeDigest, makeFoundJob, makeProgress, makeSource } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';

const FIRST = makeDigest({
  jobs: [],
  look: { state: 'never', last_at: null, is_due: true, left_today: 2, read_jobs: 0 },
});
const panel = () => screen.getByRole('region', { name: 'Look for jobs' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });

/** A look that a test holds open. */
function holdLook(api: Awaited<ReturnType<typeof renderDigest>>['api']) {
  const look: { say: (event: LookEvent) => void } = { say: vi.fn() };
  const spy = vi.spyOn(api, 'streamJobLook').mockImplementation(
    (_goesOn, onEvent, signal) =>
      new Promise<void>((_resolve, reject) => {
        look.say = onEvent;
        signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  return { spy, look };
}

describe('the look for jobs', () => {
  afterEach(() => vi.useRealTimers());

  it('says what will happen, and waits for the first click', async () => {
    const { api } = await renderDigest(FIRST);
    const { spy } = holdLook(api);
    expect(panel()).toHaveTextContent('At the moment it reads 2 lists.');
    expect(panel()).toHaveTextContent('Nothing about you is sent to these sites. No AI is asked');
    expect(panel()).toHaveTextContent('at most twice a day');
    expect(screen.getByText('The jobs that fit appear here after the first look.')).toBeVisible();
    expect(spy).not.toHaveBeenCalled();
    press('Look for Jobs');
    expect(spy).toHaveBeenCalledExactlyOnceWith(false, expect.anything(), expect.anything());
    expect(panel()).not.toHaveTextContent('started by itself');
  });

  it('begins with what somebody looks for when nobody knows it', async () => {
    const { api } = await renderDigest(
      makeDigest({
        jobs: [],
        defaults: { fields: [], levels: ['regular'] },
        look: { state: 'never', last_at: null, needs_wish: true, left_today: 2, read_jobs: 0 },
      }),
    );
    expect(screen.getByRole('heading', { name: 'First, say what you look for' })).toBeVisible();
    expect(button('Look for Jobs')).toBeNull();
    expect(await accessibilityProblems()).toEqual([]);
    const { spy } = holdLook(api);
    press('Choose What You Look For');
    const dialog = within(screen.getByRole('dialog', { name: 'What You Look For' }));
    expect(dialog.getByText('Now: none, because it has no active focus area yet.')).toBeVisible();
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows how far it is, says it now and then, and can be stopped', async () => {
    const { api, fetchDigest } = await renderDigest();
    const { look } = holdLook(api);
    press('Look Again');
    const bar = screen.getByRole('progressbar', { name: 'Look for jobs' });
    expect(bar).toHaveAttribute('aria-valuetext', 'Starting...');
    expect(screen.getByText('Looking for jobs.')).toHaveAttribute('role', 'status');
    act(() => look.say(makeProgress({ done: 1, total: 4, read_jobs: 1200, new_jobs: 2 })));
    expect(bar).toHaveAttribute('aria-valuenow', '1');
    expect(bar).toHaveAttribute('aria-valuemax', '4');
    expect(panel()).toHaveTextContent('1 of 4 lists read');
    expect(panel()).toHaveTextContent('1,200 jobs read');
    expect(panel()).toHaveTextContent('2 new');
    expect(panel()).toHaveTextContent('Reading Acme Robotics');
    expect(screen.getByText('25% of the lists are read.')).toHaveAttribute('role', 'status');
    act(() => look.say(makeProgress({ source: '' })));
    expect(panel()).not.toHaveTextContent('Reading');

    fetchDigest.mockResolvedValue(
      makeDigest({
        jobs: [makeFoundJob({ is_new: true })],
        look: { state: 'unfinished', waiting_pages: 1 },
      }),
    );
    const stop = screen.getByRole('button', { name: 'Stop' });
    stop.focus();
    fireEvent.click(stop);
    await waitFor(() => expect(button('Go On')).toBeInTheDocument());
    expect(panel()).toHaveTextContent('Not every list has been read yet: Go On reads the rest.');
    expect(panel()).toHaveTextContent('1 page of jobs could not be opened yet and waits');
    expect(screen.getByRole('heading', { name: '1 new job' })).toHaveFocus();
  });

  it('goes on with a look that was not finished', async () => {
    const { api } = await renderDigest(makeDigest({ look: { state: 'unfinished', left_today: 0 } }));
    const { spy } = holdLook(api);
    expect(button('Look Again')).not.toBeInTheDocument();
    press('Go On');
    expect(spy).toHaveBeenCalledExactlyOnceWith(true, expect.anything(), expect.anything());
  });

  it('says that it started by itself at the first opening of a day', async () => {
    const digest = makeDigest({ look: { is_due: true, left_today: 2 } });
    const { api, unmount } = await renderDigest(
      makeDigest({ settings: { ...digest.settings, starts_by_itself: false }, look: digest.look }),
    );
    expect(button('Look for Jobs')).toBeInTheDocument();
    unmount();
    vi.spyOn(Object.getPrototypeOf(api) as typeof api, 'streamJobLook').mockReturnValue(
      new Promise(() => undefined),
    );
    await renderDigest(digest);
    await waitFor(() =>
      expect(panel()).toHaveTextContent('This started by itself, because you opened the Job Digest'),
    );
    expect(button('Stop')).toBeInTheDocument();
  });

  it('says when the last look was, what it found and when the next one is possible', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 24, 18, 30));
    await renderDigest(
      makeDigest({
        // One whose page was gone, and one that somebody put aside.
        jobs: [
          makeFoundJob({ is_new: true, is_closed: true }),
          makeFoundJob({ id: 'aside', is_new: true, decision: 'dismissed' }),
        ],
        sources: [
          makeSource({ status: 'refused' }),
          makeSource({ key: 'beta', status: 'partly' }),
          makeSource({ key: 'off', status: 'failed', is_on: false }),
        ],
        look: {
          last_at: new Date(2026, 11, 24, 14, 5).toISOString(),
          left_today: 0,
          read_jobs: 1,
          waiting_pages: 12,
        },
      }),
    );
    expect(screen.getByRole('heading', { name: 'No new jobs today' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent(
      'The last look was today at 2:05 PM. 1 job was read. 12 pages of jobs could not be opened ' +
        'yet and wait for the next look. 2 lists could not be read, or only in part: ' +
        'Where to Look says why. ' +
        'Both looks of today are done, so the next one is possible tomorrow.',
    );
    expect(button('Look Again')).not.toBeInTheDocument();
    expect(button('Look for Jobs')).not.toBeInTheDocument();
  });

  it('says why a look failed, and that another window is looking', async () => {
    const { api, fetchDigest } = await renderDigest();
    vi.spyOn(api, 'streamJobLook').mockImplementation(async (_goesOn, onEvent) =>
      onEvent({ event: 'error', data: { message: 'The internet cannot be reached.' } }),
    );
    fetchDigest.mockResolvedValue(makeDigest({ look: { state: 'running' } }));
    press('Look Again');
    expect(await screen.findByRole('alert')).toHaveTextContent('The internet cannot be reached.');
    expect(panel()).toHaveTextContent('is just ending, or is under way in another window');
    expect(button('Look Again')).not.toBeInTheDocument();
  });
});
