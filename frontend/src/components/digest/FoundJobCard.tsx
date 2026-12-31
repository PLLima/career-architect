import {
  Banknote,
  Bookmark,
  BookmarkMinus,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  EyeOff,
  RotateCcw,
  ScrollText,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { FoundJob, FoundJobDetails, JobDecision } from '../../api/digestTypes';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import type { JobAim, JobWork } from '../../hooks/useJobActions';
import { initialsOf } from '../../utils/initials';
import { companyOf, titleOf } from '../../utils/jobNames';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { EntryCard } from '../ui/EntryCard';
import { Fact } from '../ui/Fact';
import { FitNotes } from '../ui/FitNotes';
import { ActionButton } from './ActionButton';
import { JobDetails } from './JobDetails';
import { toneOf } from './jobLooks';
import { JobPills } from './JobPills';
import { JobPlaces } from './JobPlaces';
import { openNotes, payText, postedText } from './jobTexts';
import { JobWorkState } from './JobWorkState';
import { PutAsideJob } from './PutAsideJob';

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
  const state = <JobWorkState {...props} />;
  if (isAside) {
    return (
      <PutAsideJob
        job={job}
        isBusy={isBusy}
        undoRef={undoRef}
        onUndo={() => onDecide(decidedBefore)}
      >
        {state}
      </PutAsideJob>
    );
  }

  const common = { describedBy: titleId, isOff: isBusy };
  const title = titleOf(job);
  const company = companyOf(job);
  const pay = payText(job);
  const open = openNotes(job);
  return (
    <EntryCard
      titleId={titleId}
      title={title}
      tone={toneOf(job)}
      mark={initialsOf(company || title)}
      facts={
        <>
          {company && <span className="font-medium text-text-secondary">{company}</span>}
          <JobPlaces places={job.places} describedBy={titleId} />
          <Fact icon={CalendarDays}>{postedText(job)}</Fact>
          {pay && <Fact icon={Banknote}>{pay}</Fact>}
        </>
      }
      pills={<JobPills job={job} />}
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
