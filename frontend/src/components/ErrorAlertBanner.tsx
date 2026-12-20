import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  ExternalLink,
  Laptop,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { GeminiTier, LLMProvider } from '../api/types';
import { parseStudioError } from '../utils/errorDisplay';
import { openViaTauriIfAvailable } from '../utils/pdfLinks';

interface ErrorAlertBannerProps {
  message: string;
  provider: LLMProvider;
  geminiConfigured: boolean;
  geminiFreeConfigured?: boolean;
  geminiFreeModel?: string | null;
  failedGeminiTier?: GeminiTier | null;
  canRetryAction?: boolean;
  providerDisabled?: boolean;
  onRetryWithFreeTier?: () => void;
  onRetryInLocalMode?: () => void;
  onSwitchProvider: (next: LLMProvider) => void;
  onDismiss: () => void;
}

export function ErrorAlertBanner({
  message,
  provider,
  geminiConfigured,
  geminiFreeConfigured = false,
  geminiFreeModel = null,
  failedGeminiTier = null,
  canRetryAction = false,
  providerDisabled = false,
  onRetryWithFreeTier,
  onRetryInLocalMode,
  onSwitchProvider,
  onDismiss,
}: ErrorAlertBannerProps) {
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  const canRetryFreeTier =
    provider === 'gemini' &&
    geminiFreeConfigured &&
    canRetryAction &&
    typeof onRetryWithFreeTier === 'function';

  const parsed = useMemo(
    () =>
      parseStudioError(message, {
        failedGeminiTier,
        geminiFreeConfigured,
        canRetryFreeTier,
      }),
    [message, failedGeminiTier, geminiFreeConfigured, canRetryFreeTier],
  );
  const isWarning = parsed.tone === 'warning';

  const showFreeTierRetry = parsed.suggestFreeTierRetry && canRetryFreeTier;
  const canSwitchToLocal = parsed.suggestLocalFallback && provider === 'gemini';
  const showLocalRetry =
    canSwitchToLocal &&
    canRetryAction &&
    typeof onRetryInLocalMode === 'function';
  const canSwitchToCloud =
    parsed.suggestCloudFallback && provider === 'ollama' && geminiConfigured;

  const handleCopyDetails = async () => {
    try {
      await navigator.clipboard.writeText(parsed.rawDetails ?? message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div
      role="alert"
      data-testid="error-alert-banner"
      className={`border-b px-4 py-3 text-xs ${
        isWarning
          ? 'border-amber-500/35 bg-amber-500/10 text-warning'
          : 'border-red-500/35 bg-red-500/10 text-danger'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
            isWarning
              ? 'bg-amber-500/20 text-warning'
              : 'bg-red-500/20 text-danger'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
        </span>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="cursor-text select-text text-xs font-semibold tracking-tight">
              {parsed.title}
            </h3>
            <button
              type="button"
              aria-label="Dismiss error alert"
              onClick={onDismiss}
              className="inline-flex h-5 w-5 shrink-0 cursor-pointer select-none items-center justify-center rounded opacity-70 transition-opacity hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="cursor-text select-text break-words leading-relaxed opacity-95">
            {parsed.summary}
          </p>

          {parsed.hint && (
            <p className="cursor-text select-text text-[11px] leading-relaxed opacity-80">
              {parsed.hint}
            </p>
          )}

          {parsed.privacyNote && (
            <p
              data-testid="free-tier-privacy-note"
              className="cursor-text select-text text-[11px] leading-relaxed opacity-75"
            >
              {parsed.privacyNote}
            </p>
          )}

          {(showFreeTierRetry ||
            canSwitchToLocal ||
            canSwitchToCloud ||
            parsed.billingUrl ||
            parsed.rawDetails) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {showFreeTierRetry && onRetryWithFreeTier && (
                <button
                  type="button"
                  disabled={providerDisabled}
                  onClick={() => {
                    onRetryWithFreeTier();
                  }}
                  title={
                    geminiFreeModel
                      ? `Retry this request once using your Gemini Free Tier key (${geminiFreeModel})`
                      : 'Retry this request once using your configured Gemini Free Tier key'
                  }
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md border border-amber-600/40 bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-text-primary shadow-2xs transition-colors enabled:hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Sparkles className="h-3 w-3 text-accent" />
                  Retry with Gemini Free Tier
                </button>
              )}

              {showLocalRetry && onRetryInLocalMode && (
                <button
                  type="button"
                  disabled={providerDisabled}
                  onClick={() => {
                    onRetryInLocalMode();
                  }}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md border border-amber-600/40 bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-text-primary shadow-2xs transition-colors enabled:hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <RotateCcw className="h-3 w-3 text-accent" />
                  Retry in Local Mode
                </button>
              )}

              {canSwitchToLocal && (
                <button
                  type="button"
                  disabled={providerDisabled}
                  onClick={() => {
                    onSwitchProvider('ollama');
                    onDismiss();
                  }}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md border border-amber-600/35 bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-text-primary shadow-2xs transition-colors enabled:hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Laptop className="h-3 w-3 text-accent" />
                  Switch to Local Mode
                </button>
              )}

              {canSwitchToCloud && (
                <button
                  type="button"
                  disabled={providerDisabled}
                  onClick={() => {
                    onSwitchProvider('gemini');
                    onDismiss();
                  }}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md border border-border-subtle bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-text-primary shadow-2xs transition-colors enabled:hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Cloud className="h-3 w-3 text-accent" />
                  Switch to Cloud Mode
                </button>
              )}

              {parsed.billingUrl && parsed.billingLabel && (
                <a
                  href={parsed.billingUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(event) => {
                    if (
                      parsed.billingUrl &&
                      openViaTauriIfAvailable(parsed.billingUrl)
                    ) {
                      event.preventDefault();
                    }
                  }}
                  className="inline-flex cursor-pointer select-none items-center gap-1 rounded-md border border-current/25 px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <ExternalLink className="h-3 w-3" />
                  {parsed.billingLabel}
                </a>
              )}

              {parsed.rawDetails && (
                <button
                  type="button"
                  aria-expanded={showDetails}
                  onClick={() => setShowDetails((prev) => !prev)}
                  className="inline-flex cursor-pointer select-none items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium opacity-80 transition-opacity hover:opacity-100"
                >
                  {showDetails ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                  Technical details
                </button>
              )}
            </div>
          )}

          {showDetails && parsed.rawDetails && (
            <div className="mt-1.5 rounded-lg border border-current/20 bg-surface-panel/80 p-2.5 text-[11px] text-text-secondary">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="cursor-text select-text font-semibold uppercase tracking-wide text-[10px] text-text-muted">
                  Raw Error Payload
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyDetails()}
                  className="inline-flex cursor-pointer select-none items-center gap-1 rounded border border-border-subtle bg-surface-elevated px-2 py-0.5 text-[10px] font-medium text-text-primary transition-colors hover:border-accent/50"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-success" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre
                role="region"
                aria-label="Error details"
                tabIndex={0}
                className="max-h-32 cursor-text select-text overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-relaxed text-text-primary"
              >
                {parsed.rawDetails}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
