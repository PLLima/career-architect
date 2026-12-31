import { Loader2 } from 'lucide-react';
import { useCallback, useId, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { FoundJob, FoundJobDetails } from '../../api/digestTypes';
import type { JobDigest } from '../../hooks/useJobDigest';
import { useLoaded } from '../../hooks/useLoaded';
import { companyOf, titleOf } from '../../utils/jobNames';
import { PostingFormView } from '../applications/PostingFormView';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { PlainText } from '../ui/PlainText';
import { SegmentedTabs, TabPanel } from '../ui/SegmentedTabs';
import { NextSteps, type NextStepsProps } from './JobDetails';

const TABS = [
  { value: 'sorted', label: 'Sorted' },
  { value: 'original', label: 'Original Text' },
] as const;

/** What a posting says: sorted into the same parts for every job, or as it is on its page. */
function PostingContent({ text, form }: Pick<FoundJobDetails, 'text' | 'form'>) {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('sorted');
  const idBase = useId();
  if (!text) {
    return (
      <p className="cursor-text select-text text-xs text-text-primary">
        The page of this job has no text that the app can read.
      </p>
    );
  }
  if (form.length === 0) {
    return <PlainText text={text} />;
  }
  return (
    <>
      <SegmentedTabs
        label="How the job posting is shown"
        idBase={idBase}
        tabs={TABS}
        value={tab}
        onChange={setTab}
      />
      <TabPanel idBase={idBase} value={tab} className="mt-4">
        {tab === 'sorted' ? <PostingFormView parts={form} headingLevel="h3" /> : <PlainText text={text} />}
      </TabPanel>
    </>
  );
}

interface PostingTextDialogProps {
  api: StudioApiClient;
  job: FoundJob;
  replaceJob: JobDigest['replaceJob'];
  /** What comes after reading it. Adding it closes the dialog, and its card says how that goes. */
  steps: Omit<NextStepsProps, 'job' | 'describedBy'>;
  onClose: () => void;
}

/** The text of a job; closing ends the reading of a page that is not known yet. */
export function PostingTextDialog({
  api,
  job,
  replaceJob,
  steps,
  onClose,
}: PostingTextDialogProps) {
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
      title={titleOf(job)}
      description={[companyOf(job), ...job.places.slice(0, 3)].filter(Boolean).join(' · ')}
      widthClass="max-w-3xl"
      closeLabel="Close dialog"
      onClose={onClose}
      footer={
        <>
          <NextSteps
            {...steps}
            job={job}
            onAdd={(aim) => {
              onClose();
              steps.onAdd(aim);
            }}
          />
          {job.url && <OpenLinkButton href={job.url} label="Open Page" subject={titleOf(job)} />}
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
        className="@container min-h-0 flex-1 overflow-y-auto px-5 py-4"
      >
        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-xs text-danger">
            <span className="min-w-0 cursor-text select-text wrap-anywhere">{error}</span>
            <button type="button" onClick={retry} className={secondaryButtonClass}>
              Try Again
            </button>
          </div>
        ) : value ? (
          <PostingContent text={value.text} form={value.form} />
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
