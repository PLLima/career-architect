/**
 * Pure parser translating raw FastAPI, Gemini SDK, Ollama, and compiler error
 * strings into structured, human-readable alert cards with actionable recovery
 * hints and collapsible raw technical details.
 */

import type { GeminiTier } from '../api/types';

type StudioErrorCategory =
  | 'connection'
  | 'spend_cap'
  | 'rate_limit'
  | 'auth'
  | 'local_model'
  | 'generic';

export interface ParseStudioErrorOptions {
  failedGeminiTier?: GeminiTier | null;
  geminiFreeConfigured?: boolean;
  canRetryFreeTier?: boolean;
}

export interface ParsedStudioError {
  category: StudioErrorCategory;
  tone: 'warning' | 'error';
  title: string;
  summary: string;
  hint: string | null;
  privacyNote: string | null;
  billingUrl: string | null;
  billingLabel: string | null;
  suggestFreeTierRetry: boolean;
  suggestLocalFallback: boolean;
  suggestCloudFallback: boolean;
  rawDetails: string | null;
}

const SINGLE_QUOTED_MESSAGE_RE = /'message'\s*:\s*'((?:[^'\\]|\\.)+)'/;
const DOUBLE_QUOTED_MESSAGE_RE = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/;
const EXCEPTION_PREFIX_RE = /^(?:[A-Za-z_][A-Za-z0-9_.]*Error|Exception)\s*:\s*/;

function unescapeMatchedMessage(raw: string): string {
  return raw.replace(/\\(['"\\])/g, '$1').trim();
}

/**
 * Extract the inner human-readable message from JSON or Python repr error
 * payloads (such as Google GenAI `ClientError: 429 RESOURCE_EXHAUSTED. {'error': ...}`).
 */
export function extractInnerErrorMessage(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const braceIdx = trimmed.indexOf('{');
  if (braceIdx !== -1) {
    const jsonCandidate = trimmed.slice(braceIdx);
    try {
      const parsed = JSON.parse(jsonCandidate) as {
        error?: { message?: unknown };
        message?: unknown;
        detail?: unknown;
      };
      const candidate =
        parsed?.error?.message ?? parsed?.message ?? parsed?.detail;
      if (typeof candidate === 'string' && candidate.trim()) {
        return candidate.trim();
      }
    } catch {
      // Fall through to Python dict repr extraction
    }
  }

  const doubleMatch = DOUBLE_QUOTED_MESSAGE_RE.exec(trimmed);
  if (doubleMatch?.[1]) {
    return unescapeMatchedMessage(doubleMatch[1]);
  }
  const singleMatch = SINGLE_QUOTED_MESSAGE_RE.exec(trimmed);
  if (singleMatch?.[1]) {
    return unescapeMatchedMessage(singleMatch[1]);
  }
  return null;
}

const FREE_TIER_PRIVACY_NOTE =
  "Privacy notice: Google's Gemini API Free Tier may use prompts and outputs to improve Google models. PII Shield still masks phone, email, and street address locally.";

export function parseStudioError(
  raw: string,
  options: ParseStudioErrorOptions = {},
): ParsedStudioError {
  const cleaned = raw.trim();
  const lower = cleaned.toLowerCase();
  const inner = extractInnerErrorMessage(cleaned);
  const failedFreeTier = options.failedGeminiTier === 'free';
  const freeRetryEligible =
    !failedFreeTier &&
    options.geminiFreeConfigured === true &&
    options.canRetryFreeTier === true;
  const hasRawPayload =
    inner !== null ||
    cleaned.includes("{'error'") ||
    cleaned.includes('{"error"') ||
    EXCEPTION_PREFIX_RE.test(cleaned);

  // The service says this in plain words already.
  if (/ could not be reached\. Check your internet connection/.test(cleaned)) {
    return {
      category: 'connection',
      tone: 'warning',
      title: 'No Connection',
      summary: cleaned,
      hint: null,
      privacyNote: null,
      billingUrl: null,
      billingLabel: null,
      suggestFreeTierRetry: false,
      suggestLocalFallback: false,
      suggestCloudFallback: false,
      rawDetails: null,
    };
  }

  const isSpendCap =
    lower.includes('spending cap') ||
    lower.includes('spend cap') ||
    lower.includes('monthly budget') ||
    lower.includes('billing account') ||
    lower.includes('insufficient credits') ||
    lower.includes('out of credits') ||
    lower.includes('credit balance');
  const isQuotaOrRateLimit =
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate-limited') ||
    lower.includes('rate limit') ||
    lower.includes('quota');

  if (failedFreeTier && (isSpendCap || isQuotaOrRateLimit)) {
    return {
      category: 'rate_limit',
      tone: 'warning',
      title: 'Gemini Free Tier Limit Reached',
      summary:
        inner ??
        'The Gemini Free Tier fallback also hit its rate or daily quota limit.',
      hint: 'Switch to Local Mode to continue offline with your local Ollama models, or wait for the Free Tier quota to reset.',
      privacyNote: null,
      billingUrl: 'https://aistudio.google.com/rate-limit',
      billingLabel: 'Free Tier Quotas',
      suggestFreeTierRetry: false,
      suggestLocalFallback: true,
      suggestCloudFallback: false,
      rawDetails: cleaned,
    };
  }

  if (isSpendCap) {
    return {
      category: 'spend_cap',
      tone: 'warning',
      title: 'Cloud API Spending Cap Reached',
      summary:
        inner ??
        'Your Google Cloud project is temporarily paused to stay within its monthly spending cap.',
      hint: freeRetryEligible
        ? 'Retry this request with your configured Gemini Free Tier key first, raise your Google Cloud spend cap, or switch to Local Mode.'
        : 'Raise your spend cap in Google Cloud Billing, switch to Local Mode, or set up the optional Free Tier retry (see the README).',
      privacyNote: freeRetryEligible ? FREE_TIER_PRIVACY_NOTE : null,
      billingUrl: 'https://console.cloud.google.com/billing',
      billingLabel: 'Manage Spend Cap',
      suggestFreeTierRetry: freeRetryEligible,
      suggestLocalFallback: !freeRetryEligible,
      suggestCloudFallback: false,
      rawDetails: cleaned,
    };
  }

  if (isQuotaOrRateLimit) {
    return {
      category: 'rate_limit',
      tone: 'warning',
      title: 'Cloud API Rate Limit Reached',
      summary:
        inner ??
        'The Cloud AI provider temporarily rate-limited this request due to quota limits.',
      hint: freeRetryEligible
        ? 'Retry this request with your Gemini Free Tier key first, wait a moment, or check your API usage.'
        : 'Wait a moment before retrying, switch to Local Mode, or set up the optional Free Tier retry (see the README).',
      privacyNote: freeRetryEligible ? FREE_TIER_PRIVACY_NOTE : null,
      billingUrl: 'https://aistudio.google.com/spend',
      billingLabel: 'Check API Usage',
      suggestFreeTierRetry: freeRetryEligible,
      suggestLocalFallback: !freeRetryEligible,
      suggestCloudFallback: false,
      rawDetails: cleaned,
    };
  }

  const isAuthError =
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    /\b(?:401|403)\b/.test(lower);

  if (isAuthError && (lower.includes('gemini') || lower.includes('api') || inner !== null)) {
    return {
      category: 'auth',
      tone: 'error',
      title: failedFreeTier
        ? 'Gemini Free Tier Authentication Failed'
        : 'Cloud API Authentication Failed',
      summary:
        inner ??
        (failedFreeTier
          ? 'The Free Tier API key was rejected or lacks permission for the free-tier model.'
          : 'The configured Cloud API key was rejected or lacks permission for this model.'),
      hint: failedFreeTier
        ? 'Check your Free Tier API key, or switch to Local Mode to continue offline.'
        : 'Check your Cloud API key, or switch to Local Mode.',
      privacyNote: null,
      billingUrl: 'https://aistudio.google.com/apikey',
      billingLabel: 'API Keys',
      suggestFreeTierRetry: false,
      suggestLocalFallback: true,
      suggestCloudFallback: false,
      rawDetails: cleaned,
    };
  }

  if (failedFreeTier) {
    return {
      category: 'generic',
      tone: 'error',
      title: 'Gemini Free Tier Retry Failed',
      summary: inner ?? cleaned.replace(EXCEPTION_PREFIX_RE, ''),
      hint: 'The Free Tier fallback did not succeed. Switch to Local Mode to run offline with your local Ollama models.',
      privacyNote: null,
      billingUrl: null,
      billingLabel: null,
      suggestFreeTierRetry: false,
      suggestLocalFallback: true,
      suggestCloudFallback: false,
      rawDetails: hasRawPayload ? cleaned : null,
    };
  }

  const isLocalModelError =
    lower.includes('ollama') ||
    lower.includes('11434') ||
    lower.includes('ollama_num_ctx') ||
    lower.includes('qwen3.5') ||
    lower.includes('qwen2.5');

  if (isLocalModelError) {
    return {
      category: 'local_model',
      tone: 'error',
      title: 'Local Model Error',
      summary: inner ?? cleaned.replace(EXCEPTION_PREFIX_RE, ''),
      hint: 'Confirm Ollama is running locally, shorten the input, or switch to Cloud Mode.',
      privacyNote: null,
      billingUrl: null,
      billingLabel: null,
      suggestFreeTierRetry: false,
      suggestLocalFallback: false,
      suggestCloudFallback: true,
      rawDetails: hasRawPayload ? cleaned : null,
    };
  }

  return {
    category: 'generic',
    tone: 'error',
    title: 'Operation Failed',
    summary: inner ?? cleaned,
    hint: null,
    privacyNote: null,
    billingUrl: null,
    billingLabel: null,
    suggestFreeTierRetry: false,
    suggestLocalFallback: false,
    suggestCloudFallback: false,
    rawDetails: hasRawPayload && inner !== null ? cleaned : null,
  };
}
