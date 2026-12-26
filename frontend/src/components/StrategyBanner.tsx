import { Compass, Cpu, Database, ExternalLink } from 'lucide-react';
import { Fragment, useState } from 'react';
import type {
  CompanyType,
  DocumentType,
  StrategyResolution,
  StrategyType,
} from '../api/types';
import { errorMessage } from '../utils/errorMessage';
import { languageName } from '../utils/languageNames';

interface StrategyBannerProps {
  resolution: StrategyResolution;
  documentType?: DocumentType;
  /** Has the company looked up again for the next document. */
  onLookUpAgain?: () => Promise<void>;
}

const STRATEGY_LABELS: Record<StrategyType, string> = {
  targeted_resume: 'Targeted ATS Resume',
  networking_resume: 'Networking Handout',
  generalist_online_resume: 'Generalist Online Resume',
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

/** What the document follows: its layout for a resume, its tone for a letter. */
function formatOf(resolution: StrategyResolution, isCoverLetter: boolean): string {
  const anglo = resolution.cultural_standard === 'anglo_saxon';
  if (isCoverLetter) {
    return anglo ? 'Anglo-Saxon register (signed)' : 'Continental register (signed)';
  }
  return anglo ? 'Anglo-Saxon format (no photo)' : 'Continental format (photo and interests)';
}

const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/** "December 1, 2026" for "2026-12-01"; nothing for anything else, since it can be a stored value. */
function dayOf(value: unknown): string {
  const time = typeof value === 'string' ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  return Number.isNaN(time) ? '' : DAY.format(time);
}

interface ResearchDayProps {
  resolution: StrategyResolution;
  onLookUpAgain: () => Promise<void>;
}

/** When the company was looked up, and the way to have that done again. */
function ResearchDay({ resolution, onLookUpAgain }: ResearchDayProps) {
  const [request, setRequest] = useState({ about: resolution, isAsked: false, outcome: '' });
  // It belongs to this answer only: the next one can come on the same day.
  const { isAsked, outcome } =
    request.about === resolution ? request : { isAsked: false, outcome: '' };
  const ask = async () => {
    if (isAsked) {
      return;
    }
    const about = resolution;
    setRequest({ about, isAsked: true, outcome: '' });
    try {
      await onLookUpAgain();
      const done = 'The next document will look this company up again.';
      setRequest({ about, isAsked: true, outcome: done });
    } catch (err) {
      const problem = errorMessage(err, 'The company cannot be looked up again.');
      setRequest({ about, isAsked: false, outcome: problem });
    }
  };
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className="cursor-text select-text">Found on {dayOf(resolution.researched_on)}.</span>
      <button
        type="button"
        aria-disabled={isAsked || undefined}
        onClick={() => void ask()}
        className="cursor-pointer font-medium text-accent hover:underline aria-disabled:cursor-default aria-disabled:text-text-muted aria-disabled:no-underline"
      >
        Look Up Again
      </button>
      <span role="status" className="cursor-text select-text">
        {outcome}
      </span>
    </span>
  );
}

/**
 * How the open document was planned: its kind, language, format and the
 * employer it targets, then why. Plain text, except for the pages about the
 * employer and the way to look it up again.
 */
export function StrategyBanner({
  resolution,
  documentType = 'resume',
  onLookUpAgain,
}: StrategyBannerProps) {
  const isCoverLetter = documentType === 'cover_letter';
  const employer = [COMPANY_TYPE_LABELS[resolution.company_type], resolution.origin_country]
    .filter(Boolean)
    .join(', ');
  const facts = [
    languageName(resolution.resolved_language),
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
          {onLookUpAgain && dayOf(resolution.researched_on) && (
            <ResearchDay resolution={resolution} onLookUpAgain={onLookUpAgain} />
          )}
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
