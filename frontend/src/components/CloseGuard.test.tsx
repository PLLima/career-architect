import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackWork } from '../utils/runningWork';
import { CloseGuard, QUIET_BEFORE_CLOSING_MS } from './CloseGuard';

type Callback = (event: { payload: null }) => void;

const finishers: Array<() => void> = [];

/** Work that runs until `finishAll`. */
function startWork(method: string, path: string) {
  act(() => {
    void trackWork(method, path, () => new Promise<void>((resolve) => finishers.push(resolve)));
  });
}

async function finishAll() {
  await act(async () => {
    finishers.splice(0).forEach((finish) => finish());
  });
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('CloseGuard in the desktop app', () => {
  let invoke: ReturnType<typeof vi.fn>;
  let requestClose: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    const callbacks: Callback[] = [];
    invoke = vi.fn().mockResolvedValue(null);
    vi.stubGlobal('__TAURI_INTERNALS__', {
      invoke,
      transformCallback: (callback: Callback) => callbacks.push(callback),
    });
    requestClose = () => act(() => callbacks.forEach((callback) => callback({ payload: null })));
    render(<CloseGuard />);
  });

  afterEach(async () => {
    await finishAll();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const sent = () =>
    invoke.mock.calls
      .filter(([command]) => !String(command).startsWith('plugin:'))
      .map(([command, args]) => (args ? `${command} ${JSON.stringify(args)}` : command));

  it('tells the window when closing would interrupt something', async () => {
    startWork('POST', '/api/pipeline/stream');
    startWork('POST', '/api/documents/save');
    expect(sent()).toEqual(['set_unfinished_work {"unfinished":true}']);
    await finishAll();
    expect(sent().at(-1)).toBe('set_unfinished_work {"unfinished":false}');
  });

  it('asks, says what is lost, and stays open by default', async () => {
    startWork('POST', '/api/pipeline/stream');
    requestClose();
    expect(sent()).toContain('close_question_shown');
    const dialog = screen.getByRole('alertdialog', { name: 'Close while work is under way?' });
    expect(dialog).toHaveTextContent('the unfinished text is lost');
    expect(dialog).toHaveTextContent('Writing a document');
    expect(screen.getByRole('button', { name: 'Keep it open' })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sent()).not.toContain('close_window');
  });

  it('says that saves are finished whatever the answer', () => {
    startWork('POST', '/api/documents/save');
    requestClose();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('still finished in the background');
    startWork('POST', '/api/latex/fix');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('but the unfinished text is lost');
    fireEvent.click(screen.getByRole('button', { name: 'Stop and close' }));
    expect(sent()).toContain('close_window');
  });

  it('says that a look for jobs goes on another time', () => {
    startWork('POST', '/api/digest/look');
    requestClose();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Looking for jobs');
    expect(dialog).toHaveTextContent(
      'If you stop now, you can go on with the look for jobs another time. What was found so far is kept.',
    );
    startWork('POST', '/api/pipeline/stream');
    expect(dialog).toHaveTextContent(
      'If you stop now, the unfinished text is lost. Afterward, you can go on with the look for jobs another time.',
    );
  });

  it('closes once everything has been quiet for a moment', async () => {
    startWork('POST', '/api/pipeline/stream');
    requestClose();
    fireEvent.click(screen.getByRole('button', { name: 'Close when finished' }));
    expect(screen.getByRole('alertdialog', { name: 'Closing when finished' })).toBeVisible();
    requestClose();
    expect(screen.getByRole('alertdialog', { name: 'Closing when finished' })).toBeVisible();
    await finishAll();
    await wait(QUIET_BEFORE_CLOSING_MS / 2);
    startWork('POST', '/api/latex/compile');
    await wait(QUIET_BEFORE_CLOSING_MS * 2);
    expect(sent()).not.toContain('close_window');
    await finishAll();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Everything is finished.');
    await wait(QUIET_BEFORE_CLOSING_MS);
    expect(sent()).toContain('close_window');
  });

  it('drops the question when the work ends before the answer', async () => {
    startWork('POST', '/api/documents/save');
    requestClose();
    await finishAll();
    await wait(QUIET_BEFORE_CLOSING_MS);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sent()).not.toContain('close_window');
  });
});

describe('CloseGuard in a browser tab', () => {
  it('lets the browser ask, only while something runs', async () => {
    render(<CloseGuard />);
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    startWork('PUT', '/api/profile/core');
    expect(leave()).toBe(true);
    await finishAll();
    expect(leave()).toBe(false);
  });
});
