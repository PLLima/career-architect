import { describe, expect, it } from 'vitest';
import { extractInnerErrorMessage, parseStudioError } from './errorDisplay';

describe('errorDisplay parser', () => {
  it('parses Google GenAI 429 RESOURCE_EXHAUSTED monthly spending cap payloads cleanly', () => {
    const raw =
      "ClientError: 429 RESOURCE_EXHAUSTED. {'error': {'code': 429, 'message': 'Your project is temporarily rate-limited to prevent exceeding its monthly spending cap. Please raise your project spend cap or wait before retrying.', 'status': 'RESOURCE_EXHAUSTED'}}";

    expect(extractInnerErrorMessage(raw)).toBe(
      'Your project is temporarily rate-limited to prevent exceeding its monthly spending cap. Please raise your project spend cap or wait before retrying.',
    );

    const parsed = parseStudioError(raw);
    expect(parsed.category).toBe('spend_cap');
    expect(parsed.tone).toBe('warning');
    expect(parsed.title).toBe('Cloud API Spending Cap Reached');
    expect(parsed.summary).toContain('monthly spending cap');
    expect(parsed.summary).not.toContain("{'error'");
    expect(parsed.suggestLocalFallback).toBe(true);
    expect(parsed.billingUrl).toBe('https://console.cloud.google.com/billing');
    expect(parsed.rawDetails).toBe(raw);
  });

  it('parses generic 429 rate-limit and local Ollama errors with targeted fallback hints', () => {
    const quota = parseStudioError(
      '429 RESOURCE_EXHAUSTED: {"error": {"message": "Quota exceeded for model."}}',
    );
    expect(quota.category).toBe('rate_limit');
    expect(quota.summary).toBe('Quota exceeded for model.');
    expect(quota.suggestLocalFallback).toBe(true);

    const ollama = parseStudioError(
      "RuntimeError: Ollama model 'qwen3.5:4b' returned empty output. Shorten the prompt or increase OLLAMA_NUM_CTX (currently 4096).",
    );
    expect(ollama.category).toBe('local_model');
    expect(ollama.title).toBe('Local Model Error');
    expect(ollama.suggestCloudFallback).toBe(true);
  });

  it('preserves plain generic errors cleanly without hiding useful context', () => {
    const parsed = parseStudioError('PDF extraction timed out.');
    expect(parsed.category).toBe('generic');
    expect(parsed.title).toBe('Operation Failed');
    expect(parsed.summary).toBe('PDF extraction timed out.');
    expect(parsed.rawDetails).toBeNull();
  });
});
