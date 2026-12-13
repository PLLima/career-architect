import {
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  Languages,
  Loader2,
  XCircle,
} from 'lucide-react';
import type {
  CompanyType,
  DocumentType,
  StrategyResolution,
  StrategyType,
} from '../api/types';
import { openViaTauriIfAvailable } from '../utils/pdfLinks';

export type ProcessItemStatus = 'idle' | 'queued' | 'running' | 'ready' | 'error';

export interface ProcessItemSummary {
  key: string;
  label: string;
  documentType?: DocumentType;
  status: ProcessItemStatus;
  resolution: StrategyResolution | null;
  pageCount: number | null;
  pageOverflow: boolean;
}

interface StrategyBannerProps {
  resolution: StrategyResolution | null;
  documentType?: DocumentType;
  activeLabel?: string;
  processItems?: ProcessItemSummary[];
  isRunning?: boolean;
  activeKey?: string;
  onSelectProcessItem?: (key: string) => void;
}

const STRATEGY_LABELS: Record<StrategyType, string> = {
  targeted_resume: 'Targeted ATS',
  networking_resume: 'Networking Handout',
  generalist_online_resume: 'Generalist Online',
  master_cv: 'Master CV',
};

const COMPANY_TYPE_LABELS: Record<CompanyType, string> = {
  startup: 'Startup',
  scaleup: 'Scale-up',
  midsize: 'Mid-sized',
  multinational: 'Multinational',
  quant_ib: 'Quant / IB',
  consulting: 'Consulting',
  research_lab: 'Research Lab',
  public_institution: 'Public Institution',
  local_corporate: 'Local Corporate',
  unknown: '',
};

function formatSourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source';
  }
}

function formatStandardShort(
  resolution: StrategyResolution | null,
  documentType?: DocumentType,
): string {
  if (!resolution) {
    return '';
  }
  if (documentType === 'cover_letter') {
    return 'Signature';
  }
  return resolution.cultural_standard === 'anglo_saxon'
    ? 'Anglo-Saxon'
    : 'Continental';
}

function isCompletedStatus(status: ProcessItemStatus): boolean {
  return status === 'ready' || status === 'error';
}

export function StrategyBanner({
  resolution,
  documentType = 'resume',
  activeLabel,
  processItems = [],
  isRunning = false,
  activeKey,
  onSelectProcessItem,
}: StrategyBannerProps) {
  const showProcessSummary = processItems.length > 1;
  if (!resolution && !showProcessSummary) {
    return null;
  }

  const completedCount = processItems.filter(
    (item) => item.status === 'ready',
  ).length;
  const isCoverLetter = documentType === 'cover_letter';
  const isAnglo = resolution?.cultural_standard === 'anglo_saxon';
  const companyTypeLabel = resolution
    ? COMPANY_TYPE_LABELS[resolution.company_type]
    : '';
  const employerBadge = resolution
    ? [companyTypeLabel, resolution.origin_country].filter(Boolean).join(' • ')
    : '';

  return (
    <div
      data-testid="strategy-resolution-banner"
      className="flex cursor-default flex-col gap-1.5 border-b border-border-subtle bg-surface-elevated/60 px-4 py-2 text-xs"
    >
      {showProcessSummary && (
        <div
          data-testid="batch-process-summary"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="cursor-text select-text text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {isRunning
              ? `Process (${completedCount}/${processItems.length} done):`
              : `Batch (${completedCount}/${processItems.length}):`}
          </span>
          {processItems.map((item) => {
            const stdShort = formatStandardShort(
              item.resolution,
              item.documentType,
            );
            const isActive = item.key === activeKey;
            const completed = isCompletedStatus(item.status);
            const isSelectable = Boolean(onSelectProcessItem) && completed;
            const pillClass =
              item.status === 'ready'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : item.status === 'running'
                  ? 'border-accent/40 bg-accent/10 text-accent'
                  : item.status === 'error'
                    ? 'border-red-500/30 bg-red-500/10 text-red-500'
                    : 'border-border-subtle bg-surface-panel text-text-muted';
            const cursorClass = isSelectable
              ? isActive
                ? 'cursor-text select-text ring-1 ring-accent'
                : 'cursor-pointer select-none hover:brightness-110'
              : completed
                ? 'cursor-text select-text'
                : 'cursor-not-allowed select-none disabled:cursor-not-allowed';
            const pillTitle = completed
              ? isActive
                ? `Viewing ${item.label}`
                : isRunning
                  ? `Inspect ${item.label} (read-only while batch runs)`
                  : `Inspect ${item.label}`
              : 'Still processing...';
            const pillAriaLabel = completed
              ? isActive
                ? `Viewing ${item.label}`
                : `Inspect ${item.label}`
              : `${item.label} (${item.status})`;
            return (
              <button
                key={item.key}
                type="button"
                data-testid={`process-pill-${item.key}`}
                aria-label={pillAriaLabel}
                title={pillTitle}
                aria-pressed={isActive}
                disabled={!isSelectable}
                onClick={() => {
                  if (isSelectable && !isActive) {
                    onSelectProcessItem?.(item.key);
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${pillClass} ${cursorClass}`}
              >
                {item.status === 'ready' && (
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                )}
                {item.status === 'running' && (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                )}
                {item.status === 'error' && (
                  <XCircle className="h-3 w-3 shrink-0" />
                )}
                {(item.status === 'queued' || item.status === 'idle') && (
                  <Clock className="h-3 w-3 shrink-0" />
                )}
                <span className="font-semibold">{item.label}</span>
                {stdShort && (
                  <span className="opacity-80">• {stdShort}</span>
                )}
                {item.pageCount !== null && (
                  <span className="opacity-80">
                    ({item.pageCount}p{item.pageOverflow ? '!' : ''})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {resolution && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {showProcessSummary && activeLabel && (
              <span className="cursor-text select-text text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                Viewing {activeLabel}:
              </span>
            )}
            <span className="inline-flex cursor-text select-text items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              <Compass className="h-3 w-3" />
              {isCoverLetter
                ? 'Cover Letter'
                : STRATEGY_LABELS[resolution.strategy]}
            </span>
            <span className="inline-flex cursor-text select-text items-center gap-1 rounded-full border border-border-subtle bg-surface-panel px-2.5 py-0.5 text-[11px] font-semibold text-text-primary">
              <Languages className="h-3 w-3 text-text-muted" />
              {resolution.resolved_language.toUpperCase()}
            </span>
            <span
              className={`inline-flex cursor-text select-text items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                isAnglo
                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-500 dark:text-sky-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
              }`}
            >
              <Globe className="h-3 w-3" />
              {isCoverLetter
                ? isAnglo
                  ? 'Anglo-Saxon Register (Signature)'
                  : 'Continental Register (Signature)'
                : isAnglo
                  ? 'Anglo-Saxon (No Photo)'
                  : 'Continental (Photo + Interests)'}
            </span>
            {employerBadge && (
              <span className="inline-flex cursor-text select-text items-center gap-1 rounded-full border border-border-subtle bg-surface-panel px-2.5 py-0.5 text-[11px] font-medium text-text-secondary">
                <Building2 className="h-3 w-3 text-text-muted" />
                {employerBadge}
              </span>
            )}
            <span
              data-testid="strategy-rationale"
              className="cursor-text select-text text-[11px] text-text-secondary"
            >
              {resolution.rationale}
            </span>
          </div>

          {resolution.company_summary && (
            <div className="flex flex-wrap items-baseline gap-2 text-[11px] leading-relaxed text-text-muted">
              <span
                data-testid="strategy-company-summary"
                className="line-clamp-2 cursor-text select-text"
              >
                {resolution.company_summary}
              </span>
              {resolution.sources.map((src) => (
                <a
                  key={src}
                  href={src}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(event) => {
                    if (openViaTauriIfAvailable(src)) {
                      event.preventDefault();
                    }
                  }}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-accent hover:underline"
                >
                  {formatSourceHost(src)}
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              ))}
            </div>
          )}

          {resolution.engineering_focus && (
            <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-text-muted">
              <Cpu className="mt-0.5 h-3 w-3 shrink-0 text-accent" />
              <span
                data-testid="strategy-engineering-focus"
                className="line-clamp-2 cursor-text select-text"
              >
                {resolution.engineering_focus}
              </span>
            </div>
          )}

          {resolution.corpus_precedent && (
            <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
              <Database className="h-3 w-3 shrink-0 text-accent" />
              <span
                data-testid="strategy-corpus-precedent"
                className="cursor-text select-text"
              >
                {resolution.corpus_precedent}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
