import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../api/client';
import type { HealthResponse } from '../api/types';
import { STARTUP_ATTEMPTS, STARTUP_RETRY_DELAY_MS, useStudioHealth } from './useStudioHealth';

type TauriWindow = Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };

const healthy = {
  status: 'ok',
  active_provider: 'gemini',
  gemini_configured: true,
} as HealthResponse;

function apiWith(fetchHealth: () => Promise<HealthResponse>): StudioApiClient {
  return { fetchHealth: vi.fn(fetchHealth) } as unknown as StudioApiClient;
}

afterEach(() => {
  vi.useRealTimers();
  delete (window as TauriWindow).__TAURI_INTERNALS__;
});

describe('useStudioHealth', () => {
  it('waits for the background service while it starts with the app', async () => {
    vi.useFakeTimers();
    const fetchHealth = vi
      .fn<() => Promise<HealthResponse>>()
      .mockRejectedValueOnce(new Error('Connection refused'))
      .mockRejectedValueOnce(new Error('Connection refused'))
      .mockResolvedValue(healthy);
    const { result } = renderHook(({ api }) => useStudioHealth(api), {
      initialProps: { api: apiWith(fetchHealth) },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(STARTUP_RETRY_DELAY_MS * 2);
    });
    expect(fetchHealth).toHaveBeenCalledTimes(3);
    expect(result.current.health).toEqual(healthy);
    expect(result.current.healthError).toBeNull();
    expect(result.current.checkingHealth).toBe(false);
  });

  it('reports the service offline after half a minute without an answer', async () => {
    vi.useFakeTimers();
    const fetchHealth = vi
      .fn<() => Promise<HealthResponse>>()
      .mockRejectedValue(new Error('Connection refused'));
    const { result } = renderHook(({ api }) => useStudioHealth(api), {
      initialProps: { api: apiWith(fetchHealth) },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(STARTUP_RETRY_DELAY_MS * STARTUP_ATTEMPTS);
    });
    expect(fetchHealth).toHaveBeenCalledTimes(STARTUP_ATTEMPTS);
    expect(result.current.health).toBeNull();
    expect(result.current.healthError).toBe('Connection refused');
    expect(result.current.checkingHealth).toBe(false);
  });

  it('stops waiting as soon as the desktop app knows why the service cannot run', async () => {
    const invoke = vi.fn(async () => 'The background service is missing from this installation.');
    (window as TauriWindow).__TAURI_INTERNALS__ = { invoke };
    const fetchHealth = vi
      .fn<() => Promise<HealthResponse>>()
      .mockRejectedValue(new Error('Connection refused'));
    const { result } = renderHook(({ api }) => useStudioHealth(api), {
      initialProps: { api: apiWith(fetchHealth) },
    });

    await waitFor(() =>
      expect(result.current.healthError).toBe(
        'The background service is missing from this installation.',
      ),
    );
    expect(fetchHealth).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('backend_problem');
  });

  it('checks once when asked again', async () => {
    const fetchHealth = vi.fn<() => Promise<HealthResponse>>().mockResolvedValue(healthy);
    const { result } = renderHook(({ api }) => useStudioHealth(api), {
      initialProps: { api: apiWith(fetchHealth) },
    });
    await waitFor(() => expect(result.current.health).toEqual(healthy));

    fetchHealth.mockRejectedValueOnce(new Error('Backend down'));
    await act(() => result.current.loadHealth());
    expect(fetchHealth).toHaveBeenCalledTimes(2);
    expect(result.current.health).toBeNull();
    expect(result.current.healthError).toBe('Backend down');
  });

  it('starts a service that stopped while the app was open, once, and waits for it', async () => {
    const invoke = vi.fn().mockResolvedValue(null);
    (window as TauriWindow).__TAURI_INTERNALS__ = { invoke };
    const fetchHealth = vi.fn<() => Promise<HealthResponse>>().mockResolvedValue(healthy);
    const { result } = renderHook(({ api }) => useStudioHealth(api), {
      initialProps: { api: apiWith(fetchHealth) },
    });
    await waitFor(() => expect(result.current.health).toEqual(healthy));
    expect(invoke).not.toHaveBeenCalled();

    vi.useFakeTimers();
    fetchHealth
      .mockRejectedValueOnce(new Error('Connection refused'))
      .mockRejectedValueOnce(new Error('Connection refused'));
    await act(async () => {
      const checked = result.current.loadHealth();
      await vi.advanceTimersByTimeAsync(STARTUP_RETRY_DELAY_MS * 2);
      await checked;
    });
    expect(invoke.mock.calls.filter(([command]) => command === 'restart_backend')).toHaveLength(1);
    expect(result.current.health).toEqual(healthy);
    expect(result.current.healthError).toBeNull();
  });
});
