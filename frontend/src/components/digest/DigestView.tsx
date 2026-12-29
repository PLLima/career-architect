import { Loader2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Application } from '../../api/applicationTypes';
import type { StudioApiClient } from '../../api/client';
import type { Digest } from '../../api/digestTypes';
import { useFoundJobs } from '../../hooks/useFoundJobs';
import type { JobDigest } from '../../hooks/useJobDigest';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { SortControls } from '../ui/SortControls';
import { FoundJobsPanel } from './FoundJobsPanel';
import { LookPanel } from './LookPanel';
import { PostingTextDialog } from './PostingTextDialog';

export interface DigestViewProps {
  api: StudioApiClient;
  jobDigest: JobDigest;
  isStudioBusy: boolean;
  onWriteResume: (application: Application) => void;
  onOpenApplication: (id: string) => void;
  onApplicationAdded: () => void;
}

const whenEmpty = ({ look }: Digest): string =>
  look.state === 'never'
    ? 'The jobs that fit appear here after the first look.'
    : 'No job fits what you look for yet.';

/** New jobs that fit: read from public lists when the view is opened, without any AI. */
export function DigestView({
  api,
  jobDigest,
  isStudioBusy,
  onWriteResume,
  onOpenApplication,
  onApplicationAdded,
}: DigestViewProps) {
  const { digest, loadError, load, replaceJob } = jobDigest;
  const [readId, setReadId] = useState('');
  const found = useFoundJobs({ api, digest, replaceJob, onWriteResume, onApplicationAdded });
  const loadDetails = useCallback(
    (id: string, signal: AbortSignal) => api.fetchFoundJob(id, signal),
    [api],
  );
  const read = digest?.jobs.find(({ id }) => id === readId);

  return (
    <main
      data-testid="digest-view"
      aria-label="Job Digest"
      // `relative` keeps hidden texts inside, which would let the whole window be scrolled.
      className="relative flex-1 overflow-y-auto bg-surface-base px-4 py-5 sm:px-6"
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="min-w-0 flex-1 basis-60 space-y-1">
            <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
              Job Digest
            </h2>
            <p className="cursor-text select-text text-xs text-text-muted">
              New jobs that fit you, from the lists of employers and job sites.
            </p>
          </div>
          {digest && <SortControls {...found.sortProps} />}
        </header>

        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-danger"
          >
            <span className="min-w-0 cursor-text select-text wrap-anywhere">{loadError}</span>
            <button type="button" onClick={() => void load()} className={secondaryButtonClass}>
              Try Again
            </button>
          </div>
        )}
        {digest ? (
          <>
            <LookPanel jobDigest={jobDigest} digest={digest} />
            <FoundJobsPanel
              found={found}
              whenEmpty={whenEmpty(digest)}
              isStudioBusy={isStudioBusy}
              loadDetails={loadDetails}
              onRead={({ id }) => setReadId(id)}
              onOpenApplication={onOpenApplication}
            />
          </>
        ) : (
          !loadError && (
            <p role="status" className="flex items-center gap-2 text-xs text-text-muted">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              Loading your Job Digest...
            </p>
          )
        )}
      </div>

      {read &&
        createPortal(
          <PostingTextDialog
            api={api}
            job={read}
            replaceJob={replaceJob}
            onClose={() => setReadId('')}
          />,
          document.body,
        )}
    </main>
  );
}
