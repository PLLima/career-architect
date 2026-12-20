import type { GeminiTier, LLMProvider } from '../api/types';

/** The model the user picked in the header, as requests carry it. */
export interface ModelChoice {
  provider?: LLMProvider;
  geminiTier?: GeminiTier | null;
}

export function modelChoiceFields({ provider, geminiTier }: ModelChoice): {
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
} {
  return {
    ...(provider && { provider }),
    ...(provider === 'gemini' && geminiTier === 'free' && { gemini_tier: 'free' }),
  };
}
