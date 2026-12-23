import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { HealthResponse, LLMProvider } from '../api/types';
import { fetchBackendProblem, restartBackend } from '../utils/desktopSettings';
import { errorMessage } from '../utils/errorMessage';

/**
 * The background service takes a few seconds to start with the app, so the
 * first check is tried again for up to half a minute before reporting it offline.
 */
export const STARTUP_ATTEMPTS = 30;
export const STARTUP_RETRY_DELAY_MS = 1000;

export interface StudioHealthState {
  health: HealthResponse | null;
  healthError: string | null;
  checkingHealth: boolean;
  provider: LLMProvider;
  loadHealth: () => Promise<void>;
  handleProviderChange: (next: LLMProvider) => void;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useStudioHealth(api: StudioApiClient): StudioHealthState {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [provider, setProvider] = useState<LLMProvider>('gemini');
  const userPickedProviderRef = useRef(false);
  const answeredBeforeRef = useRef(false);

  const applyHealth = useCallback((result: HealthResponse) => {
    answeredBeforeRef.current = true;
    setHealth(result);
    setHealthError(null);
    if (!userPickedProviderRef.current) {
      const defaultProvider: LLMProvider =
        result.active_provider === 'gemini' && result.gemini_configured !== false
          ? 'gemini'
          : 'ollama';
      setProvider(defaultProvider);
    } else if (result.gemini_configured === false) {
      setProvider('ollama');
    }
  }, []);

  /** Check up to `attempts` times; a check whose effect was cleaned up stops quietly. */
  const checkHealth = useCallback(
    async (attempts: number, isActive: () => boolean = () => true) => {
      setCheckingHealth(true);
      let limit = attempts;
      try {
        for (let attempt = 1; ; attempt += 1) {
          try {
            const result = await api.fetchHealth();
            if (isActive()) {
              applyHealth(result);
            }
            return;
          } catch (err) {
            if (answeredBeforeRef.current) {
              // It ran and is gone: start it again, and give it the time of a first start.
              answeredBeforeRef.current = false;
              if (await restartBackend()) {
                limit = STARTUP_ATTEMPTS;
              }
            }
            // The desktop shell knows when the service cannot start at all.
            const problem = await fetchBackendProblem();
            if (!isActive()) {
              return;
            }
            if (problem || attempt >= limit) {
              setHealth(null);
              setHealthError(
                problem ?? errorMessage(err, 'The background service did not answer.'),
              );
              return;
            }
            await wait(STARTUP_RETRY_DELAY_MS);
          }
        }
      } finally {
        if (isActive()) {
          setCheckingHealth(false);
        }
      }
    },
    [api, applyHealth],
  );

  const loadHealth = useCallback(() => checkHealth(1), [checkHealth]);

  const handleProviderChange = useCallback((next: LLMProvider) => {
    userPickedProviderRef.current = true;
    setProvider(next);
  }, []);

  useEffect(() => {
    let active = true;
    void checkHealth(STARTUP_ATTEMPTS, () => active);
    return () => {
      active = false;
    };
  }, [checkHealth]);

  return {
    health,
    healthError,
    checkingHealth,
    provider,
    loadHealth,
    handleProviderChange,
  };
}
