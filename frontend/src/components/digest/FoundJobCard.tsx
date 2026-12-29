import {
  Bookmark,
  BookmarkMinus,
  BriefcaseBusiness,
  CalendarDays,
  ClipboardList,
  ClipboardPlus,
  EyeOff,
  FilePlus2,
  House,
  RotateCcw,
  Scale,
  ScrollText,
  Square,
  Tag,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { type ReactNode, type Ref, useId, useRef, useState } from 'react';
import type { FoundJob, FoundJobDetails, JobDecision } from '../../api/digestTypes';
import type { JobAim, JobWork } from '../../hooks/useJobActions';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { smallButtonClass } from '../ui/dialogButtons';
import { Fact } from '../ui/Fact';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { WhyButton } from '../ui/WhyButton';
import { ActionButton } from './ActionButton';
import { FitReasons } from './FitReasons';
import { JobPlaces } from './JobPlaces';
import { LEVEL_LABELS, dayOfJob, fitLabel, isInPart } from './digestMeta';

const PILL_CLASS =
  'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight';
const QUIET_PILL_CLASS = `${PILL_CLASS} border-border-subtle bg-surface-elevated text-text-secondary`;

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
  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-dashed border-border-subtle px-3.5 py-2.5 text-xs text-text-muted"
    >
      <p className="min-w-0 cursor-text select-text wrap-anywhere">
        <span id={titleId} className="font-medium text-text-secondary">
          {job.title}
        </span>
        {job.company && `, ${job.company}`}: marked as not for you.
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

/** One job: what it is, how well it fits, and what can be done with it. */
export function FoundJobCard(props: FoundJobCardProps) {
  const { job, work, isStudioBusy, decidedBefore, loadDetails } = props;
  const { onDecide, onAdd, onRead, onOpenApplication } = props;
  const [showsWhy, setShowsWhy] = useState(false);
  const titleId = useId();
  const whyId = useId();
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
  const isDismissed = job.decision === 'dismissed';
  return (
    <article
      aria-labelledby={titleId}
      className="@container space-y-2.5 rounded-xl border border-border-subtle bg-surface-panel p-3.5 transition hover:border-accent/40"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-60 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3
              id={titleId}
              className="min-w-0 cursor-text select-text text-sm font-semibold leading-snug wrap-anywhere text-text-primary"
            >
              {job.title}
            </h3>
            {isInPart(job, 'new') && (
              <span className={`${PILL_CLASS} border-accent/40 bg-accent/10 text-accent`}>New</span>
            )}
            {job.is_closed && <span className={QUIET_PILL_CLASS}>Closed</span>}
            {job.application_id && <span className={QUIET_PILL_CLASS}>In Applications</span>}
          </div>
          <p className="flex cursor-text select-text flex-wrap items-center gap-x-3 gap-y-1 text-xs wrap-anywhere text-text-muted">
            {job.company && (
              <span className="font-medium text-text-secondary">{job.company}</span>
            )}
            <JobPlaces places={job.places} describedBy={titleId} />
            {job.workplace && <Fact icon={House}>{job.workplace}</Fact>}
            <Fact icon={BriefcaseBusiness}>{LEVEL_LABELS[job.level]}</Fact>
            {job.fields.length > 0 && <Fact icon={Tag}>{job.fields.join(' · ')}</Fact>}
            <Fact icon={CalendarDays}>
              {`${job.posted_at ? 'Posted' : 'Found'} ${dayOfJob(job)}`}
            </Fact>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDismissed ? (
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

      {job.notes.length > 0 && (
        <ul className="space-y-1">
          {job.notes.map((note) => (
            <li key={note} className="flex gap-1.5 text-xs leading-relaxed text-text-secondary">
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning"
              />
              <span className="min-w-0 cursor-text select-text wrap-anywhere">{note}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 inline-flex cursor-text select-text items-center gap-1 text-xs font-medium text-text-primary">
          <Scale aria-hidden="true" className="h-3 w-3 shrink-0" />
          {fitLabel(job.fit)}
        </span>
        <WhyButton
          isOpen={showsWhy}
          controls={whyId}
          describedBy={titleId}
          onToggle={() => setShowsWhy(!showsWhy)}
          className={smallButtonClass}
        />
        <ActionButton
          {...common}
          icon={FilePlus2}
          isOff={isBusy || isStudioBusy}
          title={isStudioBusy ? 'Available when the current documents are done' : undefined}
          onClick={() => onAdd('resume')}
        >
          Write a Resume
        </ActionButton>
        {job.application_id ? (
          <ActionButton
            {...common}
            icon={ClipboardList}
            onClick={() => onOpenApplication(job.application_id!)}
          >
            Open Application
          </ActionButton>
        ) : (
          <ActionButton {...common} icon={ClipboardPlus} onClick={() => onAdd('application')}>
            Add to Applications
          </ActionButton>
        )}
        <ActionButton describedBy={titleId} icon={ScrollText} onClick={onRead}>
          Read the Posting
        </ActionButton>
        {job.url && <OpenLinkButton href={job.url} label="Open Page" subject={job.title} />}
        {state}
      </div>
      {showsWhy && <FitReasons id={whyId} jobId={job.id} load={loadDetails} />}
    </article>
  );
}
