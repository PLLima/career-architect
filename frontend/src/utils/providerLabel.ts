const PROVIDER_LABELS: Record<string, string> = {
  gemini: 'Gemini',
  ollama: 'Ollama',
};

/** Display name of an AI provider id ("gemini" -> "Gemini"). */
export function formatProviderLabel(provider: string): string {
  const known = PROVIDER_LABELS[provider.trim().toLowerCase()];
  if (known) {
    return known;
  }
  const trimmed = provider.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}
