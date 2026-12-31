import type { FitPart } from '../../api/applicationTypes';
import { FIT_PART_LABELS } from '../../utils/fitLabels';
import { ReasonBox } from './ReasonBox';
import { VERDICT_LOOKS } from './verdictLooks';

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

type Heading = 'h4' | 'h5';

function Part({ part, heading }: { part: FitPart; heading: Heading }) {
  const { name, percent, share, met, missing, reason } = part;
  const about = percent === null ? 'Not counted' : `${percent}% · counts ${share}%`;
  return (
    <ReasonBox heading={heading} title={FIT_PART_LABELS[name]} about={about} why={reason}>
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

/** What a fit is made of, below a heading of the level above `heading`. */
export const FitParts = ({ parts, heading }: { parts: readonly FitPart[]; heading: Heading }) => (
  <>
    {parts.map((part) => (
      <Part key={part.name} part={part} heading={heading} />
    ))}
  </>
);
