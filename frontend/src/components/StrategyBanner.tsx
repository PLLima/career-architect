import { Compass, Cpu, Database, ExternalLink } from 'lucide-react';
import { Fragment } from 'react';
import type {
  CompanyType,
  DocumentType,
  LanguageCode,
  StrategyResolution,
  StrategyType,
} from '../api/types';

interface StrategyBannerProps {
  resolution: StrategyResolution;
  documentType?: DocumentType;
}

const STRATEGY_LABELS: Record<StrategyType, string> = {
  targeted_resume: 'Targeted ATS Resume',
  networking_resume: 'Networking Handout',
  generalist_online_resume: 'Generalist Online Resume',
  master_cv: 'Master CV',
};

const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  fr: 'French',
  'pt-br': 'Portuguese (Brazil)',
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

/** What the document follows: its layout for a resume, its tone for a letter. */
function formatOf(resolution: StrategyResolution, isCoverLetter: boolean): string {
  const anglo = resolution.cultural_standard === 'anglo_saxon';
  if (isCoverLetter) {
    return anglo ? 'Anglo-Saxon register (signed)' : 'Continental register (signed)';
  }
  return anglo ? 'Anglo-Saxon format (no photo)' : 'Continental format (photo and interests)';
}

/**
 * How the open document was planned: its kind, language, format and the
 * employer it targets, then why. Plain text, since none of it is a control.
 */
export function StrategyBanner({ resolution, documentType = 'resume' }: StrategyBannerProps) {
  const isCoverLetter = documentType === 'cover_letter';
  const employer = [COMPANY_TYPE_LABELS[resolution.company_type], resolution.origin_country]
    .filter(Boolean)
    .join(', ');
  const facts = [
    LANGUAGE_NAMES[resolution.resolved_language] ?? resolution.resolved_language.toUpperCase(),
    formatOf(resolution, isCoverLetter),
    employer,
  ].filter(Boolean);

  return (
    <div
      data-testid="strategy-resolution-banner"
      className="flex flex-col gap-1 border-b border-border-subtle bg-surface-elevated/60 px-4 py-2 text-[11px] leading-relaxed"
    >
      <p className="flex cursor-text select-text flex-wrap items-center gap-x-1.5 gap-y-0.5 text-text-secondary">
        <Compass aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span className="font-semibold text-text-primary">
          {isCoverLetter ? 'Cover Letter' : STRATEGY_LABELS[resolution.strategy]}
        </span>
        {facts.map((fact) => (
          <Fragment key={fact}>
            <span aria-hidden="true" className="text-text-muted">
              ·
            </span>
            <span className="sr-only">, </span>
            <span>{fact}</span>
          </Fragment>
        ))}
      </p>
      <p data-testid="strategy-rationale" className="cursor-text select-text text-text-muted">
        {resolution.rationale}
      </p>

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
              className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-accent hover:underline"
            >
              {formatSourceHost(src)}
              <ExternalLink aria-hidden="true" className="h-2.5 w-2.5" />
            </a>
          ))}
        </div>
      )}

      {resolution.engineering_focus && (
        <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-text-muted">
          <Cpu aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 text-accent" />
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
          <Database aria-hidden="true" className="h-3 w-3 shrink-0 text-accent" />
          <span
            data-testid="strategy-corpus-precedent"
            className="cursor-text select-text"
          >
            {resolution.corpus_precedent}
          </span>
        </div>
      )}
    </div>
  );
}
