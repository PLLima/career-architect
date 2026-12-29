import { useCallback } from 'react';
import type { FitPart, FoundJobDetails } from '../../api/digestTypes';
import { useLoaded } from '../../hooks/useLoaded';
import { smallButtonClass } from '../ui/dialogButtons';
import { ReasonBox } from '../ui/ReasonBox';
import { VERDICT_LOOKS } from '../ui/verdictLooks';
import { FIT_PART_LABELS } from './digestMeta';

const SIDES: Record<FitPart['name'], { met: string; missing: string }> = {
  field: { met: 'Fits what you look for', missing: 'Does not fit what you look for' },
  skills: { met: 'In your Career Database', missing: 'Not in your Career Database' },
};

function Side({
  verdict,
  label,
  names,
}: {
  verdict: 'met' | 'missing';
  label: string;
  names: readonly string[];
}) {
  const { icon: Icon, tone } = VERDICT_LOOKS[verdict];
  return (
    <li className="flex gap-2">
      <Icon aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tone}`} />
      <div className="min-w-0">
        <p className="cursor-text select-text text-xs leading-relaxed wrap-anywhere text-text-primary">
          {names.join(', ')}
        </p>
        <p className={`cursor-text select-text text-[11px] font-semibold ${tone}`}>{label}</p>
      </div>
    </li>
  );
}

function Part({ part }: { part: FitPart }) {
  const { name, percent, share, met, missing, reason } = part;
  const about = percent === null ? 'Not counted' : `${percent}% · counts ${share}%`;
  return (
    <ReasonBox heading="h4" title={FIT_PART_LABELS[name]} about={about} why={reason}>
      {met.length + missing.length > 0 && (
        <ul className="space-y-2">
          {met.length > 0 && <Side verdict="met" label={SIDES[name].met} names={met} />}
          {missing.length > 0 && (
            <Side verdict="missing" label={SIDES[name].missing} names={missing} />
          )}
        </ul>
      )}
    </ReasonBox>
  );
}

interface FitReasonsProps {
  id: string;
  jobId: string;
  load: (id: string, signal: AbortSignal) => Promise<FoundJobDetails>;
}

/** How the number of a job came about. */
export function FitReasons({ id, jobId, load }: FitReasonsProps) {
  const { value, error, retry } = useLoaded(
    useCallback((signal: AbortSignal) => load(jobId, signal), [load, jobId]),
    'The reasons could not be loaded.',
  );
  return (
    <div id={id} className="space-y-2">
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-danger">
          <span className="cursor-text select-text">{error}</span>
          <button type="button" onClick={retry} className={smallButtonClass}>
            Try Again
          </button>
        </div>
      ) : (
        <>
          <p role="status" className={value ? 'sr-only' : 'text-xs text-text-muted'}>
            {value ? '' : 'Loading the reasons...'}
          </p>
          {value?.fit_parts.map((part) => <Part key={part.name} part={part} />)}
        </>
      )}
    </div>
  );
}
