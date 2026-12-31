import { ClipboardList, ClipboardPlus, FilePlus2 } from 'lucide-react';
import { useCallback } from 'react';
import type { FoundJob, FoundJobDetails } from '../../api/digestTypes';
import type { JobAim } from '../../hooks/useJobActions';
import { useLoaded } from '../../hooks/useLoaded';
import { titleOf } from '../../utils/jobNames';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { ActionButton } from './ActionButton';
import { FitReasons } from './FitReasons';
import { termsOf } from './jobTexts';

export interface NextStepsProps {
  job: FoundJob;
  /** Id of the title of the job, for buttons that several jobs have. */
  describedBy?: string;
  isBusy: boolean;
  /** While documents are being written, the Studio cannot take another position. */
  isStudioBusy: boolean;
  onAdd: (aim: JobAim) => void;
  onOpenApplication: (id: string) => void;
}

/** What comes after a job that is worth an application. */
export function NextSteps({
  job: { application_id: applicationId },
  describedBy,
  isBusy,
  isStudioBusy,
  onAdd,
  onOpenApplication,
}: NextStepsProps) {
  const common = { describedBy, className: secondaryButtonClass };
  return (
    <>
      {applicationId ? (
        <ActionButton
          {...common}
          icon={ClipboardList}
          isOff={isBusy}
          onClick={() => onOpenApplication(applicationId)}
        >
          Open Application
        </ActionButton>
      ) : (
        <ActionButton
          {...common}
          icon={ClipboardPlus}
          isOff={isBusy}
          onClick={() => onAdd('application')}
        >
          Add to Applications
        </ActionButton>
      )}
      <ActionButton
        {...common}
        icon={FilePlus2}
        isOff={isBusy || isStudioBusy}
        title={isStudioBusy ? 'Available when the current documents are done' : undefined}
        onClick={() => onAdd('resume')}
      >
        Write a Resume
      </ActionButton>
    </>
  );
}

interface JobDetailsProps extends NextStepsProps {
  id: string;
  loadDetails: (id: string, signal: AbortSignal) => Promise<FoundJobDetails>;
}

/** Everything else about a job: its terms, why it fits as it does, and what comes next. */
export function JobDetails({ id, loadDetails, ...steps }: JobDetailsProps) {
  const { job } = steps;
  const details = useLoaded(
    useCallback((signal: AbortSignal) => loadDetails(job.id, signal), [loadDetails, job.id]),
    'The reasons could not be loaded.',
  );
  return (
    <div id={id} className="mt-3 space-y-3 border-t border-border-subtle pt-3">
      <dl className="grid gap-x-6 gap-y-2 text-xs @md:grid-cols-2 @3xl:grid-cols-3">
        {termsOf(job).map(({ label, text }) => (
          <div key={label} className="min-w-0">
            <dt className="cursor-text select-text text-[11px] text-text-muted">{label}</dt>
            <dd className="cursor-text select-text wrap-anywhere text-text-primary">{text}</dd>
          </div>
        ))}
      </dl>
      {details.value?.credits.map((credit) => (
        <p
          key={credit}
          className="cursor-text select-text text-[11px] wrap-anywhere text-text-muted"
        >
          {credit}
        </p>
      ))}
      <FitReasons {...details} />
      <div className="flex flex-wrap items-center gap-2">
        <NextSteps {...steps} />
        {job.url && <OpenLinkButton href={job.url} label="Open Page" subject={titleOf(job)} />}
      </div>
    </div>
  );
}
