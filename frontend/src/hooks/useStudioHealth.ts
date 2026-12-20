import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../api/client';
import type { HealthResponse, LLMProvider } from '../api/types';
import { errorMessage } from '../utils/errorMessage';

export interface StudioHealthState {
  health: HealthResponse | null;
  healthError: string | null;
  checkingHealth: boolean;
  provider: LLMProvider;
  loadHealth: () => Promise<void>;
  handleProviderChange: (next: LLMProvider) => void;
}

export function useStudioHealth(api: StudioApiClient): StudioHealthState {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [provider, setProvider] = useState<LLMProvider>('gemini');
  const userPickedProviderRef = useRef(false);

  const loadHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const result = await api.fetchHealth();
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
    } catch (err) {
      setHealth(null);
      setHealthError(
        errorMessage(err, 'The background service did not answer.'),
      );
    } finally {
      setCheckingHealth(false);
    }
  }, [api]);

  const handleProviderChange = useCallback((next: LLMProvider) => {
    userPickedProviderRef.current = true;
    setProvider(next);
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return {
    health,
    healthError,
    checkingHealth,
    provider,
    loadHealth,
    handleProviderChange,
  };
}
