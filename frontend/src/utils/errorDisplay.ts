/**
 * Pure parser translating raw FastAPI, Gemini SDK, Ollama, and compiler error
 * strings into structured, human-readable alert cards with actionable recovery
 * hints and collapsible raw technical details.
 */

export type StudioErrorCategory =
  | 'spend_cap'
  | 'rate_limit'
  | 'auth'
  | 'local_model'
  | 'generic';

export interface ParsedStudioError {
  category: StudioErrorCategory;
  tone: 'warning' | 'error';
  title: string;
  summary: string;
  hint: string | null;
  billingUrl: string | null;
  billingLabel: string | null;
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

export function parseStudioError(raw: string): ParsedStudioError {
  const cleaned = raw.trim();
  const lower = cleaned.toLowerCase();
  const inner = extractInnerErrorMessage(cleaned);
  const hasRawPayload =
    inner !== null ||
    cleaned.includes("{'error'") ||
    cleaned.includes('{"error"') ||
    EXCEPTION_PREFIX_RE.test(cleaned);

  const isSpendCap =
    lower.includes('spending cap') ||
    lower.includes('spend cap') ||
    lower.includes('monthly budget') ||
    lower.includes('billing account');
  const isQuotaOrRateLimit =
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate-limited') ||
    lower.includes('rate limit') ||
    lower.includes('quota');

  if (isSpendCap) {
    return {
      category: 'spend_cap',
      tone: 'warning',
      title: 'Cloud API Spending Cap Reached',
      summary:
        inner ??
        'Your Google Cloud project is temporarily paused to stay within its monthly spending cap.',
      hint: 'Raise your spend cap in Google Cloud Billing, wait before retrying, or switch to Local Mode to continue offline.',
      billingUrl: 'https://console.cloud.google.com/billing',
      billingLabel: 'Manage Spend Cap',
      suggestLocalFallback: true,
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
      hint: 'Wait a moment before retrying, check your Gemini API quota, or switch to Local Mode.',
      billingUrl: 'https://aistudio.google.com/spend',
      billingLabel: 'Check API Usage',
      suggestLocalFallback: true,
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
      title: 'Cloud API Authentication Failed',
      summary:
        inner ??
        'The configured Cloud API key was rejected or lacks permission for this model.',
      hint: 'Verify GEMINI_API_KEY in .env or switch to Local Mode.',
      billingUrl: 'https://aistudio.google.com/apikey',
      billingLabel: 'API Keys',
      suggestLocalFallback: true,
      suggestCloudFallback: false,
      rawDetails: cleaned,
    };
  }

  const isLocalModelError =
    lower.includes('ollama') ||
    lower.includes('11434') ||
    lower.includes('ollama_num_ctx') ||
    lower.includes('qwen3.5');

  if (isLocalModelError) {
    return {
      category: 'local_model',
      tone: 'error',
      title: 'Local Model Error',
      summary: inner ?? cleaned.replace(EXCEPTION_PREFIX_RE, ''),
      hint: 'Confirm Ollama is running locally, shorten the input, or switch to Cloud Mode.',
      billingUrl: null,
      billingLabel: null,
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
    billingUrl: null,
    billingLabel: null,
    suggestLocalFallback: false,
    suggestCloudFallback: false,
    rawDetails: hasRawPayload && inner !== null ? cleaned : null,
  };
}
