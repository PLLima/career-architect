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
      "RuntimeError: Ollama model 'qwen3.5:4b' returned empty output. Shorten the prompt or increase the model's context window (currently 4096).",
    );
    expect(ollama.category).toBe('local_model');
    expect(ollama.title).toBe('Local Model Error');
    expect(ollama.suggestCloudFallback).toBe(true);
  });

  it('names a lost connection, also when the Free Tier was tried', () => {
    const said =
      'Your Career Database could not be reached. Check your internet connection, and try again.';
    for (const options of [{}, { failedGeminiTier: 'free' as const }]) {
      expect(parseStudioError(said, options)).toMatchObject({
        category: 'connection',
        title: 'No Connection',
        summary: said,
        rawDetails: null,
      });
    }
  });

  it('preserves plain generic errors cleanly without hiding useful context', () => {
    const parsed = parseStudioError('PDF extraction timed out.');
    expect(parsed.category).toBe('generic');
    expect(parsed.title).toBe('Operation Failed');
    expect(parsed.summary).toBe('PDF extraction timed out.');
    expect(parsed.rawDetails).toBeNull();
  });

  it('proposes Gemini Free Tier retry first on Paid spend-cap/quota errors, then escalates to Local Mode if Free Tier fails', () => {
    const spendCap =
      "ClientError: 429 RESOURCE_EXHAUSTED. {'error': {'code': 429, 'message': 'Your project is temporarily rate-limited to prevent exceeding its monthly spending cap.'}}";

    const paidFailure = parseStudioError(spendCap, {
      failedGeminiTier: 'paid',
      geminiFreeConfigured: true,
      canRetryFreeTier: true,
    });
    expect(paidFailure.suggestFreeTierRetry).toBe(true);
    expect(paidFailure.suggestLocalFallback).toBe(false);
    expect(paidFailure.privacyNote).toContain('Gemini API Free Tier');

    const freeFailure = parseStudioError(
      '429 RESOURCE_EXHAUSTED: {"error": {"message": "Free tier daily quota reached."}}',
      {
        failedGeminiTier: 'free',
        geminiFreeConfigured: true,
        canRetryFreeTier: true,
      },
    );
    expect(freeFailure.title).toBe('Gemini Free Tier Limit Reached');
    expect(freeFailure.suggestFreeTierRetry).toBe(false);
    expect(freeFailure.suggestLocalFallback).toBe(true);
    expect(freeFailure.privacyNote).toBeNull();

    const freeGenericFailure = parseStudioError('Upstream timeout', {
      failedGeminiTier: 'free',
      geminiFreeConfigured: true,
      canRetryFreeTier: true,
    });
    expect(freeGenericFailure.title).toBe('Gemini Free Tier Retry Failed');
    expect(freeGenericFailure.suggestFreeTierRetry).toBe(false);
    expect(freeGenericFailure.suggestLocalFallback).toBe(true);
  });

  it('handles auth errors (paid & free), double-quoted regex fallback, empty input, and quota free-tier retry', () => {
    expect(extractInnerErrorMessage('   ')).toBeNull();
    expect(
      extractInnerErrorMessage('Malformed: "message": "Regex extracted \\"quote\\""'),
    ).toBe('Regex extracted "quote"');

    const paidAuth = parseStudioError(
      '401 UNAUTHENTICATED: Gemini API_KEY_INVALID',
    );
    expect(paidAuth.category).toBe('auth');
    expect(paidAuth.title).toBe('Cloud API Authentication Failed');
    expect(paidAuth.suggestLocalFallback).toBe(true);

    const freeAuth = parseStudioError(
      '403 PERMISSION_DENIED for Gemini API',
      { failedGeminiTier: 'free' },
    );
    expect(freeAuth.category).toBe('auth');
    expect(freeAuth.title).toBe('Gemini Free Tier Authentication Failed');
    expect(freeAuth.summary).toContain('Free Tier API key');

    const quotaWithFreeRetry = parseStudioError('429 rate limit exceeded', {
      failedGeminiTier: 'paid',
      geminiFreeConfigured: true,
      canRetryFreeTier: true,
    });
    expect(quotaWithFreeRetry.category).toBe('rate_limit');
    expect(quotaWithFreeRetry.suggestFreeTierRetry).toBe(true);
    expect(quotaWithFreeRetry.privacyNote).toContain('Privacy notice');
  });
});
