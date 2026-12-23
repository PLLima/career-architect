import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessibilityProblems } from '../test/axe';
import type { RunProgress } from '../utils/runProgress';
import { GenerationProgress } from './GenerationProgress';

const NOTE = 'The blueprint appears here as soon as it is ready.';

describe('GenerationProgress', () => {
  const start = new Date('2026-12-23T00:30:00Z').getTime();
  const progress: RunProgress = {
    step: 3,
    stepCount: 9,
    message: 'Planning the resume (EN)...',
    detail: 'The AI model is choosing the studies and projects.',
    startedAt: start - 65_000,
    messageAt: start - 4000,
    finished: [
      { message: 'Researching Acme', milliseconds: 58_000 },
      { message: 'Reading your Career Database', milliseconds: 3000 },
    ],
  };
  const show = (current: RunProgress | null, message: string) =>
    render(
      <main>
        <GenerationProgress progress={current} message={message} note={NOTE} testId="card" />
      </main>,
    );

  beforeEach(() => {
    vi.useFakeTimers({ now: start, toFake: ['Date', 'setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says what is done now, how far the run is and how long each step took', () => {
    show(progress, progress.message);
    expect(screen.getByText('Planning the resume (EN)...')).toBeInTheDocument();
    expect(screen.getByText(progress.detail)).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Progress' });
    expect(bar).toHaveAttribute('aria-valuetext', 'Step 3 of 9');
    expect(bar).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByText('4 s in this step, 1 min 5 s in total')).toBeInTheDocument();
    const finished = within(screen.getByRole('list', { name: 'Finished steps' }));
    expect(finished.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Researching Acme58 s',
      'Reading your Career Database3 s',
    ]);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText('6 s in this step, 1 min 7 s in total')).toBeInTheDocument();
  });

  it('shows only the message until the first numbered step', () => {
    show(null, 'Starting...');
    expect(screen.getByText('Starting...')).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('has no known accessibility problem', async () => {
    vi.useRealTimers();
    show(progress, progress.message);
    expect(await accessibilityProblems()).toEqual([]);
  });
});
