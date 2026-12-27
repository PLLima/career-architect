import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  CircleX,
  FileText,
  Loader2,
  type LucideIcon,
  RefreshCcw,
  Scale,
  Square,
  UserRound,
} from 'lucide-react';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import type {
  Application,
  Match,
  MatchLine,
  MatchPart as CountedPart,
  MatchVerdict,
} from '../../api/applicationTypes';
import type { MatchRun } from '../../hooks/useMatchChecks';
import { countOf } from '../../utils/countOf';
import { localIsoDate } from '../../utils/localTime';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { BRIEF_LABELS, hasBrief } from './applicationMeta';
import { DetailsPart } from './DetailsPart';
import {
  LINE_KIND_LABELS,
  MATCH_PART_LABELS,
  matchLabel,
  proofLabel,
  sortedLines,
  verdictLabel,
} from './matchMeta';
import { OutdatedNote } from './OutdatedNote';

const TEXT_CLASS = 'cursor-text select-text text-xs leading-relaxed wrap-anywhere';

/** An icon next to the words, so that color is never the only sign. */
const VERDICT_LOOKS: Record<MatchVerdict, { icon: LucideIcon; tone: string }> = {
  met: { icon: CircleCheck, tone: 'text-success' },
  partly: { icon: CircleDashed, tone: 'text-warning' },
  missing: { icon: CircleX, tone: 'text-danger' },
  only_you: { icon: UserRound, tone: 'text-info' },
  not_about_the_work: { icon: CircleMinus, tone: 'text-text-muted' },
  not_compared: { icon: CircleHelp, tone: 'text-text-muted' },
};

const WHY_NOT_COUNTED: Record<Exclude<CountedPart['reason'], ''>, string> = {
  too_few: 'The job posting asks for too little to give a number.',
  no_focus_areas:
    'This does not count, because your Career Database has no active focus area to compare it with.',
  nothing_said: 'This does not count, because the job posting says nothing about it.',
  nothing_counts: 'This does not count, because nothing in it could be compared.',
};

function Lines({ lines }: { lines: readonly MatchLine[] }) {
  return (
    <ul className="space-y-2.5">
      {lines.map((line) => {
        const { icon: Icon, tone } = VERDICT_LOOKS[line.verdict];
        const kind = LINE_KIND_LABELS[line.kind];
        return (
          <li key={`${line.kind} ${line.text}`} className="flex gap-2">
            <Icon aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tone}`} />
            <div className="min-w-0 space-y-0.5">
              <p className={`${TEXT_CLASS} text-text-primary`}>{line.text}</p>
              <p className="cursor-text select-text text-[11px] text-text-muted">
                <span className={`font-semibold ${tone}`}>{verdictLabel(line)}</span>
                {kind && ` · ${kind}`}
              </p>
              {line.note && <p className={`${TEXT_CLASS} text-text-secondary`}>{line.note}</p>}
              {line.proof.map((proof) => (
                <p
                  key={`${proof.section} ${proof.id} ${proof.title}`}
                  className="cursor-text select-text text-[11px] wrap-anywhere text-text-muted"
                >
                  {proofLabel(proof)}
                </p>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Some lines of the posting: what is missing first, and what is met on request in a long list. */
function LineGroup({
  title,
  about,
  why,
  lines,
}: {
  title: string;
  /** How it counts. */
  about: string;
  /** Why it does not count. */
  why?: string;
  lines: readonly MatchLine[];
}) {
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const { shown, folded } = sortedLines(lines);
  const more = countOf(folded.length, shown.length > 0 ? 'more line' : 'line');
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <section className="space-y-2.5 rounded-lg border border-border-subtle bg-surface-base px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h5 className="cursor-text select-text text-xs font-semibold text-text-primary">{title}</h5>
        <span className="cursor-text select-text text-[11px] text-text-muted">{about}</span>
      </div>
      {why && <p className={`${TEXT_CLASS} text-text-muted`}>{why}</p>}
      {shown.length > 0 && <Lines lines={shown} />}
      {folded.length > 0 && (
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={isOpen ? id : undefined}
          aria-label={`${more}: ${title}`}
          onClick={() => setOpen(!isOpen)}
          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-text-muted transition hover:text-text-primary"
        >
          <Chevron aria-hidden="true" className="h-3 w-3" />
          {more}
        </button>
      )}
      {isOpen && folded.length > 0 && (
        <div id={id}>
          <Lines lines={folded} />
        </div>
      )}
    </section>
  );
}

const countsAs = ({ percent, share, points, max_points: most }: CountedPart): string =>
  percent === null
    ? 'Not counted'
    : `${percent}% · counts ${share}% · ${points} of ${countOf(most, 'point')}`;

/** How the number came about: its parts, and why every line is met or not. */
function Reasons({ match }: { match: Match }) {
  return (
    <>
      {match.parts
        .filter(({ lines, reason }) => lines.length > 0 || reason)
        .map((part) => (
          <LineGroup
            key={part.name}
            title={MATCH_PART_LABELS[part.name]}
            about={countsAs(part)}
            why={part.reason ? WHY_NOT_COUNTED[part.reason] : undefined}
            lines={part.lines}
          />
        ))}
      {match.score !== null && (
        <p className="cursor-text select-text text-[11px] text-text-muted">
          The number is the average of these parts, by how much each one counts. A required line or
          a task gives up to 2 points and any other line 1 point. One that is only partly met gives
          half of them, and one that only you can tell does not count.
        </p>
      )}
      {match.conditions.length > 0 && (
        <LineGroup
          title={BRIEF_LABELS.conditions}
          about="Does not change the number"
          lines={match.conditions}
        />
      )}
    </>
  );
}

interface MatchPartProps {
  application: Application;
  run: MatchRun | undefined;
  /** Its texts are being put in English, which a check would do a second time. */
  isBlocked: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onCheck: () => void;
  onStop: () => void;
  onEditPosting: () => void;
}

/** How much of what a posting asks for the Career Database proves, and why. */
export function MatchPart({
  application,
  run,
  isBlocked,
  headingRef,
  onCheck,
  onStop,
  onEditPosting,
}: MatchPartProps) {
  const { posting, match } = application;
  const isRunning = Boolean(run?.isRunning);
  const wasRunning = useRef(isRunning);
  const hasForm = hasBrief(posting.brief);
  const day = match ? localIsoDate(match.checked_at) : '';
  // What another method has worked out is not shown: the two would be compared.
  const isShown = match !== null && match.outdated !== 'method';

  // Stop is gone together with the focus it had, and the keyboard must not start over.
  useEffect(() => {
    if (wasRunning.current && !isRunning && document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
    wasRunning.current = isRunning;
  }, [headingRef, isRunning]);

  return (
    <DetailsPart title="Match" icon={Scale} headingRef={headingRef}>
      {!match && (
        <p className={`${TEXT_CLASS} text-text-secondary`}>
          {hasForm || posting.description
            ? 'The AI compares every line of the job posting with your Career Database, and the app counts how much of it your entries prove. This is not your chance of being hired.'
            : 'The match can be checked once the job posting has a text.'}
        </p>
      )}
      {match?.outdated === 'method' && (
        <p className={`${TEXT_CLASS} text-text-secondary`}>
          The match was checked on {day}, but it is worked out in another way now. Check it again to
          see it.
        </p>
      )}
      {match && isShown && (
        <>
          <div className="space-y-0.5">
            {matchLabel(match) && (
              <p className="cursor-text select-text text-sm font-semibold wrap-anywhere text-text-primary">
                {matchLabel(match)}
              </p>
            )}
            <p className={`${TEXT_CLASS} text-text-muted`}>
              Checked on {day}. It says how much of what the job posting asks for your Career
              Database proves, not how likely you are to be hired.
            </p>
          </div>
          {match.outdated === 'changed' && (
            <OutdatedNote>
              The job posting, your answers or your Career Database changed after that. Check the
              match again to see what it is now.
            </OutdatedNote>
          )}
        </>
      )}
      {posting.is_brief_outdated && (
        <OutdatedNote>
          The match compares the standard form of the job posting, which is out of date, because the
          text was changed after the form was written. Renew the form first, and then check the
          match.
        </OutdatedNote>
      )}
      {run?.error && (
        <p
          role="alert"
          className="cursor-text select-text rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger"
        >
          {run.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {hasForm || posting.description ? (
          <button
            type="button"
            // Not `disabled`, which would take the focus away from whoever just pressed it.
            aria-disabled={isRunning || isBlocked}
            title={isBlocked ? 'Available when its texts are in English' : undefined}
            onClick={() => {
              if (!isRunning && !isBlocked) {
                onCheck();
              }
            }}
            className={`${secondaryButtonClass} aria-disabled:cursor-not-allowed aria-disabled:opacity-45`}
          >
            {match ? (
              <RefreshCcw aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <Scale aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {match ? 'Check Again' : 'Check the Match with AI'}
          </button>
        ) : (
          <button type="button" onClick={onEditPosting} className={secondaryButtonClass}>
            <FileText aria-hidden="true" className="h-3.5 w-3.5" />
            Edit Job Posting
          </button>
        )}
        <span role="status" className="text-xs text-text-muted">
          {isRunning && (
            <span className="inline-flex items-center gap-2">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin" />
              {run?.isWritingForm
                ? 'Putting the job posting in its standard form first...'
                : 'Checking the match...'}
            </span>
          )}
        </span>
        {isRunning && (
          <button type="button" onClick={onStop} className={secondaryButtonClass}>
            <Square aria-hidden="true" className="h-3 w-3" />
            Stop
          </button>
        )}
      </div>
      {match && isShown && <Reasons match={match} />}
    </DetailsPart>
  );
}
