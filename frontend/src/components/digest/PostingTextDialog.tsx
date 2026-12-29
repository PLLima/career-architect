import { Loader2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { FoundJob } from '../../api/digestTypes';
import type { JobDigest } from '../../hooks/useJobDigest';
import { useLoaded } from '../../hooks/useLoaded';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';
import { OpenLinkButton } from '../ui/OpenLinkButton';

interface PostingTextDialogProps {
  api: StudioApiClient;
  job: FoundJob;
  replaceJob: JobDigest['replaceJob'];
  onClose: () => void;
}

/** The text of a job; closing ends the reading of a page that is not known yet. */
export function PostingTextDialog({ api, job, replaceJob, onClose }: PostingTextDialogProps) {
  // Reading the page of the job stores its text, which must not load it a second time.
  const [{ id, has_text: isStored }] = useState(job);
  const { value, error, retry } = useLoaded(
    useCallback(
      async (signal: AbortSignal) => {
        if (isStored) {
          return api.fetchFoundJob(id, signal);
        }
        const found = await api.readFoundJob(id, signal);
        replaceJob(id, found);
        return found;
      },
      [api, id, isStored, replaceJob],
    ),
    'The text of this job could not be loaded.',
  );

  return (
    <DialogFrame
      title={job.title}
      description={[job.company, ...job.places.slice(0, 3)].filter(Boolean).join(' · ')}
      widthClass="max-w-3xl"
      closeLabel="Close dialog"
      onClose={onClose}
      footer={
        <>
          {job.url && <OpenLinkButton href={job.url} label="Open Page" subject={job.title} />}
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Close
          </button>
        </>
      }
    >
      {/* Reachable by keyboard, because a long text has to be scrolled. */}
      <div
        role="region"
        aria-label="Text of the job posting"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto px-5 py-4"
      >
        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-xs text-danger">
            <span className="min-w-0 cursor-text select-text wrap-anywhere">{error}</span>
            <button type="button" onClick={retry} className={secondaryButtonClass}>
              Try Again
            </button>
          </div>
        ) : value ? (
          <p className="cursor-text select-text whitespace-pre-wrap text-xs leading-relaxed wrap-anywhere text-text-primary">
            {value.text || 'The page of this job has no text that the app can read.'}
          </p>
        ) : (
          <p role="status" className="flex items-center gap-2 text-xs text-text-muted">
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            {isStored ? 'Loading the text...' : 'Reading the page of the job...'}
          </p>
        )}
      </div>
    </DialogFrame>
  );
}
