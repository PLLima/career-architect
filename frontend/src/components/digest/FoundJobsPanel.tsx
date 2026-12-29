import { useRef } from 'react';
import type { FoundJob, FoundJobDetails } from '../../api/digestTypes';
import type { FoundJobs } from '../../hooks/useFoundJobs';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { CountTiles } from '../ui/CountTiles';
import { FoundJobCard } from './FoundJobCard';

const DELETED_LATER =
  'Closed jobs and jobs that are not for you are deleted 60 days after the app last saw them. Jobs that you saved or added to Applications stay.';

export const EMPTY_CLASS =
  'cursor-text select-text rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs leading-relaxed text-text-muted';

interface FoundJobsPanelProps {
  found: FoundJobs;
  /** What is said while there is no job at all. */
  whenEmpty: string;
  isStudioBusy: boolean;
  loadDetails: (id: string, signal: AbortSignal) => Promise<FoundJobDetails>;
  onRead: (job: FoundJob) => void;
  onOpenApplication: (id: string) => void;
}

/** The jobs that fit what a person looks for. */
export function FoundJobsPanel({
  found,
  whenEmpty,
  isStudioBusy,
  loadDetails,
  onRead,
  onOpenApplication,
}: FoundJobsPanelProps) {
  const topRef = useRef<HTMLDivElement | null>(null);
  if (found.tiles.every(({ count }) => count === 0)) {
    return <p className={EMPTY_CLASS}>{whenEmpty}</p>;
  }
  return (
    <div className="space-y-4">
      <CountTiles
        label="Show jobs by where they stand"
        columnsClass="@md:grid-cols-3 @3xl:grid-cols-6"
        tiles={found.tiles}
        value={found.part}
        onChange={found.showPart}
      />
      <BrowseBar itemNoun="jobs" {...found.barProps} />
      <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
        {found.part === 'dismissed' || found.part === 'closed'
          ? DELETED_LATER
          : 'The fit is only a first idea, worked out without AI: it compares the title and the text of a job with what you look for and with your Career Database.'}
      </p>
      <div ref={topRef} className="space-y-2.5">
        {found.jobs.map((job) => (
          <FoundJobCard
            key={job.id}
            job={job}
            work={found.workOn(job.id)}
            isStudioBusy={isStudioBusy}
            decidedBefore={found.decidedBefore(job)}
            loadDetails={loadDetails}
            onDecide={(decision) => found.decide(job, decision)}
            onAdd={(aim, withoutText) => found.add(job, aim, withoutText)}
            onStopReading={() => found.stopReading(job.id)}
            onRead={() => onRead(job)}
            onOpenApplication={onOpenApplication}
          />
        ))}
        {!found.hasMatches && (
          <p className={EMPTY_CLASS}>No jobs match your search and filters.</p>
        )}
      </div>
      {(found.paginationProps.total > PAGE_SIZE_OPTIONS[0] ||
        found.paginationProps.pageCount > 1) && (
        <PaginationControls
          label="Jobs pages"
          itemNoun="jobs"
          {...found.paginationProps}
          onPageChange={(page) => {
            found.paginationProps.onPageChange(page);
            topRef.current?.scrollIntoView?.({ block: 'start' });
          }}
        />
      )}
    </div>
  );
}
