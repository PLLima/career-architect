import { ArrowRight, Loader2, Search, SlidersHorizontal, Square } from 'lucide-react';
import { type RefObject, useRef } from 'react';
import type { Digest, DigestProgress } from '../../api/digestTypes';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import type { JobDigest, JobLook } from '../../hooks/useJobDigest';
import { countOf } from '../../utils/countOf';
import { today } from '../../utils/days';
import { dayOrTime, localIsoDate } from '../../utils/localTime';
import { countOfJobs } from '../../utils/pastedLinks';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { ActionButton } from './ActionButton';
import { newJobsIn } from './digestMeta';

const TEXT_CLASS = 'cursor-text select-text text-xs leading-relaxed text-text-secondary';

const INLINE_BUTTON_CLASS =
  'cursor-pointer font-medium text-accent underline underline-offset-2 hover:text-accent-hover';

/** Jobs stay new for the day, so that a second look does not take the mark from the first ones. */
const isFromToday = ({ look }: Digest): boolean =>
  look.last_at !== null && localIsoDate(look.last_at) === today();

/** What happens before anything is asked of any site. */
function Introduction({ digest: { look } }: { digest: Digest }) {
  return (
    <div className="max-w-3xl space-y-2">
      <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
        Find open jobs that fit you
      </h3>
      <p className={TEXT_CLASS}>
        The app reads public lists of open jobs, on the pages of employers and on job sites, and
        keeps the jobs that fit what you look for. A look reads {countOf(look.lists, 'list')} at
        the moment. Under What You Look For and Where and When to Look, you can change both before
        you start.
      </p>
      <p className={TEXT_CLASS}>
        Nothing about you is sent to these sites. Those with a search of their own are only asked
        for your countries, regions, fields and kinds of jobs, as if you had typed them there. No AI
        is asked, so looking for jobs costs nothing.
      </p>
      <p className={TEXT_CLASS}>
        The app looks only while it is open. After this first time, it also starts by itself when
        you open the Job Digest for the first time on a day. You can turn that off.
      </p>
    </div>
  );
}

const PHASES: Record<DigestProgress['phase'], { title: string; noun: string }> = {
  lists: { title: 'Step 1 of 2: reading the lists', noun: 'list' },
  texts: { title: 'Step 2 of 2: reading the pages of jobs that can fit', noun: 'page' },
};

function Progress({ progress }: { progress: DigestProgress | null }) {
  const { phase, done, total, source, read_jobs: read, new_jobs: found } = progress ?? {
    phase: 'lists' as const,
    done: 0,
    total: 0,
    source: '',
    read_jobs: 0,
    new_jobs: 0,
  };
  const { title, noun } = PHASES[phase];
  const share = total > 0 ? Math.min(1, done / total) : 0;
  const counted =
    total > 0 ? `${done.toLocaleString('en-US')} of ${countOf(total, noun)} read` : 'Starting...';
  // Said four times and not with every list, which nobody could listen to.
  const quarter = Math.floor(share * 4) * 25;
  return (
    <div className="space-y-1.5">
      <p className="cursor-text select-text text-xs font-medium text-text-primary">{title}</p>
      <div
        role="progressbar"
        aria-label="Look for jobs"
        aria-valuemin={0}
        aria-valuemax={total || undefined}
        aria-valuenow={total > 0 ? done : undefined}
        aria-valuetext={counted}
        className="h-1.5 overflow-hidden rounded-full border border-border-subtle bg-surface-elevated"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <p className="flex cursor-text select-text flex-wrap gap-x-3 gap-y-0.5 text-xs text-text-secondary">
        <span className="font-medium text-text-primary">{counted}</span>
        <span>{countOfJobs(read)} read</span>
        <span>{found.toLocaleString('en-US')} new</span>
      </p>
      {source && (
        <p className="cursor-text select-text text-[11px] wrap-anywhere text-text-muted">
          Reading {source}
        </p>
      )}
      <p role="status" className="sr-only">
        {title}. {quarter > 0 && `${quarter}% are read.`}
      </p>
    </div>
  );
}

function Running({ look, onStop }: { look: JobLook; onStop: () => void }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-60 space-y-2">
        <h3 className="flex cursor-text select-text items-center gap-2 text-sm font-semibold text-text-primary">
          <Loader2
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin text-accent motion-reduce:animate-none"
          />
          Looking for jobs
        </h3>
        <p className={TEXT_CLASS}>
          {look.isAutomatic &&
            'This started by itself, because you opened the Job Digest for the first time today. '}
          You can use the rest of the app meanwhile.
        </p>
        <Progress progress={look.progress} />
      </div>
      <button type="button" onClick={onStop} className={secondaryButtonClass}>
        <Square aria-hidden="true" className="h-3 w-3" />
        Stop
      </button>
    </div>
  );
}

/** What the last look found, and what it did not get to. */
function LastLook({
  digest,
  titleRef,
  onShowProblems,
}: {
  digest: Digest;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onShowProblems: () => void;
}) {
  const { look } = digest;
  const found = newJobsIn(digest);
  return (
    <div className="min-w-0 flex-1 basis-60 space-y-1">
      <h3
        ref={titleRef}
        tabIndex={-1}
        className="cursor-text select-text text-sm font-semibold text-text-primary outline-none"
      >
        {found > 0 ? countOf(found, 'new job') : 'No new jobs'}
        {isFromToday(digest) && ' today'}
      </h3>
      <p className={TEXT_CLASS}>
        {look.last_at && `The last look was ${dayOrTime(look.last_at)}. `}
        {countOfJobs(look.read_jobs)} {look.read_jobs === 1 ? 'was' : 'were'} read.{' '}
        {look.state === 'unfinished' && 'Not every list has been read yet: Go On reads the rest. '}
        {look.waiting_pages > 0 &&
          `${countOf(look.waiting_pages, 'page')} of jobs could not be opened yet and ${
            look.waiting_pages === 1 ? 'waits' : 'wait'
          } for the next look. `}
        {look.problems > 0 && (
          <>
            {countOf(look.problems, 'list')} could not be read, or only in part.{' '}
            <button type="button" onClick={onShowProblems} className={INLINE_BUTTON_CLASS}>
              Show Why
            </button>
          </>
        )}
      </p>
    </div>
  );
}

/** The first step of somebody whose Career Database does not say yet what they look for. */
function WishFirst({ onChoose }: { onChoose: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
      <div className="min-w-0 flex-1 basis-60 space-y-1">
        <h4 className="cursor-text select-text text-xs font-semibold text-text-primary">
          First, say what you look for
        </h4>
        <p className={TEXT_CLASS}>
          Choose at least one field of work, from nursing to software. The active focus areas of
          your Career Database count, too, once you have some.
        </p>
      </div>
      <ActionButton icon={SlidersHorizontal} className={primaryButtonClass} onClick={onChoose}>
        Choose What You Look For
      </ActionButton>
    </div>
  );
}

interface LookPanelProps {
  jobDigest: JobDigest;
  digest: Digest;
  onChooseWish: () => void;
  /** Shows the lists that could not be read. */
  onShowProblems: () => void;
}

/** The look for jobs: what it is about, how far it is, and what the last one found. */
export function LookPanel({
  jobDigest,
  digest,
  onChooseWish,
  onShowProblems,
}: LookPanelProps) {
  const { look, isElsewhere, start, stop } = jobDigest;
  const { state, needs_wish: needsWish } = digest.look;
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The button to stop it.
  useFocusWhenGone(look.isRunning, titleRef);

  const isFirst = state === 'never';
  const canGoOn = state === 'unfinished';
  const begin = (goesOn: boolean) => () => void start(goesOn);
  return (
    <section
      aria-label="Look for jobs"
      className="space-y-3 rounded-xl border border-border-subtle bg-surface-panel p-4"
    >
      {look.isRunning ? (
        <Running look={look} onStop={stop} />
      ) : isElsewhere ? (
        <p role="status" className={`${TEXT_CLASS} flex items-center gap-2`}>
          <Loader2
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none"
          />
          A look for jobs is just ending, or is under way in another window.
        </p>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          {isFirst ? (
            <Introduction digest={digest} />
          ) : (
            <LastLook digest={digest} titleRef={titleRef} onShowProblems={onShowProblems} />
          )}
          <div className="flex flex-wrap items-center gap-2">
            {canGoOn && !needsWish && (
              <ActionButton
                icon={ArrowRight}
                className={primaryButtonClass}
                onClick={begin(true)}
              >
                Go On
              </ActionButton>
            )}
            {!needsWish && (
              <ActionButton
                icon={Search}
                className={canGoOn ? secondaryButtonClass : primaryButtonClass}
                onClick={begin(false)}
              >
                {canGoOn || isFromToday(digest) ? 'Look Again' : 'Look for Jobs'}
              </ActionButton>
            )}
          </div>
        </div>
      )}
      {needsWish && !look.isRunning && !isElsewhere && <WishFirst onChoose={onChooseWish} />}
      {look.error && (
        <p
          role="alert"
          className="cursor-text select-text rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs wrap-anywhere text-danger"
        >
          {look.error}
        </p>
      )}
    </section>
  );
}
