import { describe, expect, it } from 'vitest';
import { getSectionLabel } from '../components/database/sectionMeta';
import { formatProviderLabel } from './providerLabel';

describe('display labels', () => {
  it('capitalises AI provider ids', () => {
    expect(formatProviderLabel('gemini')).toBe('Gemini');
    expect(formatProviderLabel(' OLLAMA ')).toBe('Ollama');
    expect(formatProviderLabel('mistral')).toBe('Mistral');
    expect(formatProviderLabel('')).toBe('');
  });

  it('maps section keys to their display names', () => {
    expect(getSectionLabel('projects')).toBe('Projects');
    expect(getSectionLabel('focusAreas')).toBe('Focus Areas');
    expect(getSectionLabel('unknown')).toBe('unknown');
  });
});
