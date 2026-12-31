import {
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CircleMinus,
  FileText,
  Loader2,
  type LucideIcon,
  RefreshCcw,
  Scale,
  Square,
  UserRound,
} from 'lucide-react';
import { type RefObject, useId, useRef, useState } from 'react';
import type {
  Application,
  FirstFit,
  Match,
  MatchLine,
  MatchPart as CountedPart,
  MatchVerdict,
} from '../../api/applicationTypes';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import type { MatchRun } from '../../hooks/useMatchChecks';
import { countOf } from '../../utils/countOf';
import { localIsoDate } from '../../utils/localTime';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { FitNotes } from '../ui/FitNotes';
import { FitParts } from '../ui/FitParts';
import { ReasonBox } from '../ui/ReasonBox';
import { VERDICT_LOOKS } from '../ui/verdictLooks';
import { WhyButton } from '../ui/WhyButton';
import { BRIEF_LABELS } from './applicationMeta';
import { DetailsPart } from './DetailsPart';
import {
  LINE_KIND_LABELS,
  MATCH_PART_LABELS,
  canCompare,
  firstFitText,
  matchLabel,
  proofLabel,
  shownMatch,
  sortedLines,
  verdictLabel,
  whyNoMatch,
} from './matchMeta';
import { OutdatedNote } from './OutdatedNote';

const TEXT_CLASS = 'cursor-text select-text text-xs leading-relaxed wrap-anywhere';

const LINE_LOOKS: Record<MatchVerdict, { icon: LucideIcon; tone: string }> = {
  ...VERDICT_LOOKS,
  only_you: { icon: UserRound, tone: 'text-text-secondary' },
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
        const { icon: Icon, tone } = LINE_LOOKS[line.verdict];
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
    <ReasonBox title={title} about={about} why={why}>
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
    </ReasonBox>
  );
}

const countsAs = ({ percent, share, points, max_points: most }: CountedPart): string =>
  percent === null
    ? 'Not counted'
    : `${percent}% · counts ${share}% · ${points} of ${countOf(most, 'point')}`;

/** How the number came about: its parts, and why every line is met or not. */
function Reasons({ id, match }: { id: string; match: Match }) {
  return (
    <div id={id} className="space-y-2">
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
    </div>
  );
}

/** How the number came about that the app works out without AI. */
const FitReasons = ({ id, fit }: { id: string; fit: FirstFit }) => (
  <div id={id} className="space-y-2">
    <FitParts parts={fit.parts} heading="h5" />
    <p className="cursor-text select-text text-[11px] text-text-muted">
      The number is the average of these parts, by how much each one counts. It is worked out as in
      the Job Digest, with the fields that you look for there.
    </p>
  </div>
);

const ABOUT_FIT =
  'The app worked this out without AI, from the field of the work and from the tools and methods that the job posting names. It is a first idea, and not your chance of being hired. The AI can compare every line of the job posting with your Career Database instead.';

/** What the match means, or what is missing for one. */
function aboutMatch(application: Application): string {
  const { match, first_fit: fit } = application;
  const day = match ? localIsoDate(match.checked_at) : '';
  if (shownMatch(application)) {
    return `Checked on ${day}. It says how much of what the job posting asks for your Career Database proves, not how likely you are to be hired.`;
  }
  return {
    no_posting:
      'There was no job posting, so there is nothing to compare with your Career Database. If there is one after all, select Edit Job Posting, say there whether it is still open, and add its text.',
    no_text:
      'There is nothing to compare with your Career Database, because the job posting has no text. Add it with Edit Job Posting, and then check the match.',
    older_method: `The match was checked on ${day}, but it is worked out in another way now. Check it again to see it.${fit ? ` ${ABOUT_FIT}` : ''}`,
    unchecked: fit
      ? ABOUT_FIT
      : 'The AI compares every line of the job posting with your Career Database, and the app counts how much of it your entries prove. This is not your chance of being hired.',
  }[whyNoMatch(application)];
}

interface MatchPartProps {
  application: Application;
  run: MatchRun | undefined;
  /** Why it cannot be checked now, such as its texts being put in English, or nothing. */
  blocked: string | undefined;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onCheck: () => void;
  onStop: () => void;
  onEditPosting: () => void;
}

/** How much of what a posting asks for the Career Database proves, and on request why. */
export function MatchPart({
  application,
  run,
  blocked,
  headingRef,
  onCheck,
  onStop,
  onEditPosting,
}: MatchPartProps) {
  const { posting } = application;
  const isRunning = Boolean(run?.isRunning);
  const match = shownMatch(application);
  const fit = match ? null : application.first_fit;
  const canCheck = canCompare(posting);
  const [showsWhy, setShowsWhy] = useState(false);
  const whyRef = useRef<HTMLButtonElement>(null);
  const whyId = useId();

  // The button to stop it.
  useFocusWhenGone(isRunning, headingRef);
  // A button of the reasons, where a click does not move the focus, such as on macOS.
  useFocusWhenGone(showsWhy, whyRef);

  return (
    <DetailsPart title="Match" icon={Scale} headingRef={headingRef}>
      <div className="space-y-0.5">
        <p className="cursor-text select-text text-sm font-semibold wrap-anywhere text-text-primary">
          {match ? matchLabel(match) : firstFitText(application)}
        </p>
        <p className={`${TEXT_CLASS} text-text-muted`}>{aboutMatch(application)}</p>
      </div>
      {fit && <FitNotes notes={fit.notes} />}
      {match?.outdated && (
        <OutdatedNote>
          The job posting, your answers or your Career Database changed after that.{' '}
          {canCheck
            ? 'Check the match again to see what it is now.'
            : 'Add the text of the job posting with Edit Job Posting to check the match again.'}
        </OutdatedNote>
      )}
      {posting.is_brief_outdated && (
        <OutdatedNote>
          The match compares the standard form of the job posting, which is out of date, because the
          text was changed after the form was written. Write it again or correct it first, and then
          check the match.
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
        {(match ?? fit) && (
          <WhyButton
            ref={whyRef}
            isOpen={showsWhy}
            controls={whyId}
            onToggle={() => setShowsWhy(!showsWhy)}
            className={secondaryButtonClass}
          />
        )}
        {canCheck ? (
          <button
            type="button"
            // Not `disabled`, which would take the focus away from whoever just pressed it.
            aria-disabled={isRunning || Boolean(blocked)}
            title={blocked}
            onClick={() => {
              if (!isRunning && !blocked) {
                onCheck();
              }
            }}
            className={`${secondaryButtonClass} aria-disabled:cursor-not-allowed aria-disabled:opacity-45`}
          >
            {application.match ? (
              <RefreshCcw aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <Scale aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {application.match ? 'Check Again' : 'Check the Match with AI'}
          </button>
        ) : (
          <button
            type="button"
            disabled={Boolean(blocked)}
            title={blocked}
            onClick={onEditPosting}
            className={secondaryButtonClass}
          >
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
      {match && showsWhy && <Reasons id={whyId} match={match} />}
      {fit && showsWhy && <FitReasons id={whyId} fit={fit} />}
    </DetailsPart>
  );
}
