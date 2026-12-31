import { useRef } from 'react';
import type { Digest, FoundJob, FoundJobDetails } from '../../api/digestTypes';
import type { FoundJobs } from '../../hooks/useFoundJobs';
import { BrowseBar } from '../ui/BrowseBar';
import { CountTiles } from '../ui/CountTiles';
import { EMPTY_CLASS } from './emptyState';
import { FoundJobCard } from './FoundJobCard';
import { HiddenJobs } from './HiddenJobs';
import { ListPages } from './ListPages';
import type { WishPart } from './wishParts';

const DELETED_LATER =
  'Closed jobs and jobs that are not for you are deleted 60 days after the app last saw them. Jobs that you saved or added to Applications stay.';

interface FoundJobsPanelProps {
  found: FoundJobs;
  digest: Pick<Digest, 'hidden' | 'not_kept'>;
  /** What is said while there is no job at all. */
  whenEmpty: string;
  isStudioBusy: boolean;
  loadDetails: (id: string, signal: AbortSignal) => Promise<FoundJobDetails>;
  onRead: (job: FoundJob) => void;
  onOpenApplication: (id: string) => void;
  onChangeWish: (part: WishPart) => void;
}

/** The jobs that fit what a person looks for. */
export function FoundJobsPanel({
  found,
  digest,
  whenEmpty,
  isStudioBusy,
  loadDetails,
  onRead,
  onOpenApplication,
  onChangeWish,
}: FoundJobsPanelProps) {
  const topRef = useRef<HTMLDivElement | null>(null);
  const hidden = <HiddenJobs {...digest} onChange={onChangeWish} />;
  if (found.tiles.every(({ count }) => count === 0)) {
    return (
      <div className="space-y-4">
        {hidden}
        <p className={EMPTY_CLASS}>{whenEmpty}</p>
      </div>
    );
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
      {found.part === '' && hidden}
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
      <ListPages label="Jobs pages" itemNoun="jobs" topRef={topRef} {...found.paginationProps} />
    </div>
  );
}
