import {
  Archive,
  Banknote,
  Bookmark,
  BookmarkMinus,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  EyeOff,
  House,
  type LucideIcon,
  RotateCcw,
  Scale,
  ScrollText,
  Sparkles,
  Split,
  Square,
  Undo2,
} from 'lucide-react';
import { type ReactNode, type Ref, useId, useRef, useState } from 'react';
import type { MatchLevel } from '../../api/applicationTypes';
import type { FoundJob, FoundJobDetails, JobDecision, Workplace } from '../../api/digestTypes';
import type { JobAim, JobWork } from '../../hooks/useJobActions';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { fitLabel } from '../../utils/fitLabels';
import { initialsOf } from '../../utils/initials';
import { companyOf, titleOf } from '../../utils/jobNames';
import { primaryButtonClass, secondaryButtonClass, smallButtonClass } from '../ui/dialogButtons';
import { EntryCard } from '../ui/EntryCard';
import { Fact } from '../ui/Fact';
import { FitNotes } from '../ui/FitNotes';
import { Pill } from '../ui/Pill';
import type { Tone } from '../ui/tones';
import { ActionButton } from './ActionButton';
import {
  type JobPart,
  LEVEL_LABELS,
  PART_TONES,
  WORKPLACE_LABELS,
  isInPart,
} from './digestMeta';
import { JobDetails } from './JobDetails';
import { JobPlaces } from './JobPlaces';
import { openNotes, payText, postedText } from './jobTexts';

const STEP_LABELS: Record<NonNullable<JobWork['step']>, string> = {
  deciding: 'Saving...',
  reading: 'Reading the page of the job first...',
  adding: 'Adding it to Applications...',
};

export interface FoundJobCardProps {
  job: FoundJob;
  work: JobWork;
  /** While documents are being written, the Studio cannot take another position. */
  isStudioBusy: boolean;
  /** What was decided before a job was put aside a moment ago, so that this can be undone. */
  decidedBefore: JobDecision | undefined;
  loadDetails: (id: string, signal: AbortSignal) => Promise<FoundJobDetails>;
  onDecide: (decision: JobDecision) => void;
  onAdd: (aim: JobAim, withoutText?: boolean) => void;
  onStopReading: () => void;
  onRead: () => void;
  onOpenApplication: (id: string) => void;
}

type WorkStateProps = Pick<FoundJobCardProps, 'work' | 'onAdd' | 'onStopReading'>;

function WorkState({ work, onAdd, onStopReading }: WorkStateProps) {
  const { step, error, aim } = work;
  return (
    <>
      <div role="status" className="text-xs text-text-muted empty:hidden">
        {step && STEP_LABELS[step]}
      </div>
      {step === 'reading' && (
        <button type="button" onClick={onStopReading} className={smallButtonClass}>
          <Square aria-hidden="true" className="h-3 w-3" />
          Stop
        </button>
      )}
      {error && (
        <div
          role="alert"
          className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger"
        >
          <span className="min-w-0 cursor-text select-text wrap-anywhere">{error}</span>
          {aim && (
            <button type="button" onClick={() => onAdd(aim, true)} className={smallButtonClass}>
              Go On Without the Text
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A job that was put aside a moment ago: one line, so that a slip can be undone here. */
function PutAside({
  job,
  isBusy,
  undoRef,
  onUndo,
  children,
}: {
  job: FoundJob;
  isBusy: boolean;
  undoRef: Ref<HTMLButtonElement>;
  onUndo: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const company = companyOf(job);
  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-dashed border-border-subtle px-3.5 py-2.5 text-xs text-text-muted"
    >
      <p className="min-w-0 cursor-text select-text wrap-anywhere">
        <span id={titleId} className="font-medium text-text-secondary">
          {titleOf(job)}
        </span>
        {company && `, ${company}`}: marked as not for you.
      </p>
      <ActionButton
        ref={undoRef}
        icon={Undo2}
        describedBy={titleId}
        isOff={isBusy}
        onClick={onUndo}
      >
        Undo
      </ActionButton>
      {children}
    </article>
  );
}

/** The state of a job that counts most, which also colors its edge. */
const STATES: { part: JobPart; label: string; icon: LucideIcon }[] = [
  { part: 'dismissed', label: 'Not for me', icon: EyeOff },
  { part: 'closed', label: 'Closed', icon: Archive },
  { part: 'applications', label: 'In Applications', icon: ClipboardCheck },
  { part: 'saved', label: 'Saved', icon: Bookmark },
  { part: 'new', label: 'New', icon: Sparkles },
];

const FIT_TONES: Record<MatchLevel, Tone> = {
  strong: 'good',
  good: 'good',
  partial: 'neutral',
  weak: 'neutral',
};

const WORKPLACE_ICONS: Record<Workplace, LucideIcon> = {
  on_site: Building2,
  hybrid: Split,
  remote: House,
};

/** What a job is in a few words, each of them with an icon. */
function JobPills({ job, states }: { job: FoundJob; states: typeof STATES }) {
  const { fit, level, works } = job;
  return (
    <>
      {states.map(({ part, label, icon }) => (
        <Pill key={part} icon={icon} tone={PART_TONES[part]}>
          {label}
        </Pill>
      ))}
      <Pill icon={Scale} tone={FIT_TONES[fit.level]}>
        {fitLabel(fit)}
      </Pill>
      <Pill icon={BriefcaseBusiness}>{LEVEL_LABELS[level]}</Pill>
      {works && <Pill icon={WORKPLACE_ICONS[works]}>{WORKPLACE_LABELS[works]}</Pill>}
    </>
  );
}

/** One job: what it is, how well it fits, and what can be done with it. */
export function FoundJobCard(props: FoundJobCardProps) {
  const { job, work, isStudioBusy, decidedBefore, loadDetails } = props;
  const { onDecide, onAdd, onRead, onOpenApplication } = props;
  const [isExpanded, setExpanded] = useState(false);
  const titleId = useId();
  const detailsId = useId();
  const undoRef = useRef<HTMLButtonElement>(null);
  const notForMeRef = useRef<HTMLButtonElement>(null);
  const isAside = decidedBefore !== undefined;
  useFocusWhenGone(!isAside, undoRef);
  useFocusWhenGone(isAside, notForMeRef);

  const isBusy = work.step !== undefined;
  const state = <WorkState {...props} />;
  if (isAside) {
    return (
      <PutAside
        job={job}
        isBusy={isBusy}
        undoRef={undoRef}
        onUndo={() => onDecide(decidedBefore)}
      >
        {state}
      </PutAside>
    );
  }

  const common = { describedBy: titleId, isOff: isBusy };
  const states = STATES.filter(({ part }) => isInPart(job, part));
  const title = titleOf(job);
  const company = companyOf(job);
  const pay = payText(job);
  const open = openNotes(job);
  return (
    <EntryCard
      titleId={titleId}
      title={title}
      tone={states[0] ? PART_TONES[states[0].part] : FIT_TONES[job.fit.level]}
      mark={initialsOf(company || title)}
      facts={
        <>
          {company && <span className="font-medium text-text-secondary">{company}</span>}
          <JobPlaces places={job.places} describedBy={titleId} />
          <Fact icon={CalendarDays}>{postedText(job)}</Fact>
          {pay && <Fact icon={Banknote}>{pay}</Fact>}
        </>
      }
      pills={<JobPills job={job} states={states} />}
      actions={
        // Two short rows next to the title, or below it in a narrow window.
        <div className="flex flex-col gap-2 @2xl:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              describedBy={titleId}
              icon={ScrollText}
              className={primaryButtonClass}
              onClick={onRead}
            >
              Read the Posting
            </ActionButton>
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={isExpanded ? detailsId : undefined}
              aria-describedby={titleId}
              onClick={() => setExpanded(!isExpanded)}
              className={secondaryButtonClass}
            >
              Details
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${
                  isExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {job.decision === 'dismissed' ? (
              <ActionButton {...common} icon={RotateCcw} onClick={() => onDecide('none')}>
                Show Again
              </ActionButton>
            ) : (
              <>
                {job.decision === 'saved' ? (
                  <ActionButton {...common} icon={BookmarkMinus} onClick={() => onDecide('none')}>
                    Remove from Saved
                  </ActionButton>
                ) : (
                  <ActionButton {...common} icon={Bookmark} onClick={() => onDecide('saved')}>
                    Save
                  </ActionButton>
                )}
                <ActionButton
                  {...common}
                  ref={notForMeRef}
                  icon={EyeOff}
                  onClick={() => onDecide('dismissed')}
                >
                  Not for Me
                </ActionButton>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="mt-2 space-y-1 empty:hidden">
        <FitNotes notes={job.notes} />
        {open.map((note) => (
          <p
            key={note}
            className="flex cursor-text select-text gap-1.5 text-xs leading-relaxed text-text-muted"
          >
            <CircleHelp aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{note}</span>
          </p>
        ))}
      </div>
      <div className={`flex flex-wrap items-center gap-2 ${isBusy || work.error ? 'mt-2' : ''}`}>
        {state}
      </div>
      {isExpanded && (
        <JobDetails
          id={detailsId}
          job={job}
          describedBy={titleId}
          isBusy={isBusy}
          isStudioBusy={isStudioBusy}
          loadDetails={loadDetails}
          onAdd={onAdd}
          onOpenApplication={onOpenApplication}
        />
      )}
    </EntryCard>
  );
}
