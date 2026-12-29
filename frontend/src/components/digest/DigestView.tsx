import { BriefcaseBusiness, ListChecks, Loader2, SlidersHorizontal } from 'lucide-react';
import { type ReactNode, useCallback, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Application } from '../../api/applicationTypes';
import type { StudioApiClient } from '../../api/client';
import type { Digest, DigestSource } from '../../api/digestTypes';
import { useBrowse } from '../../hooks/useBrowse';
import { useFoundJobs } from '../../hooks/useFoundJobs';
import type { JobDigest } from '../../hooks/useJobDigest';
import { forgetDraft } from '../../hooks/useKeptDraft';
import { useSourceSwitches } from '../../hooks/useSourceSwitches';
import { announce } from '../../utils/announce';
import { errorMessage } from '../../utils/errorMessage';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { DIGEST_DRAFT_KEY, type DigestForm, keptDigestForm } from '../../utils/unsavedForms';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { SegmentedTabs, TabPanel } from '../ui/SegmentedTabs';
import { SortControls } from '../ui/SortControls';
import { AddSourceDialog } from './AddSourceDialog';
import { SOURCE_BROWSE, sourceText } from './digestBrowse';
import { describeWanted } from './digestMeta';
import { FoundJobsPanel } from './FoundJobsPanel';
import { LookPanel } from './LookPanel';
import { PostingTextDialog } from './PostingTextDialog';
import { SourcesPanel } from './SourcesPanel';
import { WantedDialog } from './WantedDialog';

export interface DigestViewProps {
  api: StudioApiClient;
  jobDigest: JobDigest;
  isStudioBusy: boolean;
  onWriteResume: (application: Application) => void;
  onOpenApplication: (id: string) => void;
  onApplicationAdded: () => void;
}

type OpenDialog =
  | { [Form in DigestForm]: { form: Form } }[DigestForm]
  | { form: 'posting'; id: string }
  | { form: 'remove'; source: DigestSource };

type DigestTab = 'jobs' | 'sources';

const NO_SOURCES: DigestSource[] = [];

/** The form that was open when the app ended, if there is one. */
function keptDialog(): OpenDialog | null {
  const form = keptDigestForm();
  return form ? { form } : null;
}

const whenEmpty = ({ look }: Digest): string =>
  look.state === 'never'
    ? 'The jobs that fit appear here after the first look.'
    : 'No job fits what you look for yet. Under What You Look For you can add fields of work, kinds of jobs or countries, and Where to Look shows what was left out of each list.';

/** New jobs that fit: read from public lists when the view is opened, without any AI. */
export function DigestView({
  api,
  jobDigest,
  isStudioBusy,
  onWriteResume,
  onOpenApplication,
  onApplicationAdded,
}: DigestViewProps) {
  const { digest, loadError, load, replace, replaceJob } = jobDigest;
  const tabsId = useId();
  const [dialog, setDialog] = useState<OpenDialog | null>(keptDialog);
  const [tab, setTab] = useState<DigestTab>(dialog?.form === 'source' ? 'sources' : 'jobs');
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const found = useFoundJobs({ api, digest, replaceJob, onWriteResume, onApplicationAdded });
  const sources = digest?.sources ?? NO_SOURCES;
  const switches = useSourceSwitches(api, replace);
  const sourceBrowse = useBrowse({
    items: sources,
    config: SOURCE_BROWSE,
    ctx: null,
    searchText: sourceText,
    // Its groups are easier to survey on one page.
    initialPageSize: PAGE_SIZE_OPTIONS[PAGE_SIZE_OPTIONS.length - 1],
  });
  const loadDetails = useCallback(
    (id: string, signal: AbortSignal) => api.fetchFoundJob(id, signal),
    [api],
  );

  const openDialog = (next: OpenDialog) => {
    setError(null);
    setDialog(next);
  };
  const closeDialog = () => {
    setError(null);
    setDialog(null);
  };

  /** Saves a form; what was typed stays in it when that fails. */
  const save = async (work: () => Promise<Digest>, done: string) => {
    setSaving(true);
    setError(null);
    try {
      replace(await work());
      forgetDraft(DIGEST_DRAFT_KEY);
      closeDialog();
      announce(done);
    } catch (err) {
      setError(errorMessage(err, 'The change could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const formProps = { isSaving, error, onClose: closeDialog };
  const renderDialog = (now: Digest, open: OpenDialog): ReactNode => {
    if (open.form === 'wanted') {
      return (
        <WantedDialog
          {...formProps}
          digest={now}
          onSave={(settings) => void save(() => api.updateDigestSettings(settings), 'Saved.')}
        />
      );
    }
    if (open.form === 'source') {
      return (
        <AddSourceDialog
          api={api}
          sources={now.sources}
          onAdded={(next) => {
            replace(next);
            closeDialog();
            announce('List added.');
          }}
          onClose={closeDialog}
        />
      );
    }
    if (open.form === 'remove') {
      const { key, name } = open.source;
      return (
        <ConfirmDialog
          title="Remove this list?"
          confirmLabel="Remove List"
          busy={isSaving}
          onConfirm={() => void save(() => api.removeDigestSource(key), 'List removed.')}
          onCancel={closeDialog}
        >
          {error ??
            `The app no longer reads “${name}”. Jobs that you saved or added to Applications stay.`}
        </ConfirmDialog>
      );
    }
    const job = now.jobs.find(({ id }) => id === open.id);
    return (
      job && (
        <PostingTextDialog api={api} job={job} replaceJob={replaceJob} onClose={closeDialog} />
      )
    );
  };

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
            <p className="cursor-text select-text text-xs wrap-anywhere text-text-muted">
              {digest
                ? describeWanted(digest)
                : 'New jobs that fit you, from the lists of employers and job sites.'}
            </p>
          </div>
          {digest && (
            <button
              type="button"
              onClick={() => openDialog({ form: 'wanted' })}
              className={`${secondaryButtonClass} h-8`}
            >
              <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
              What You Look For
            </button>
          )}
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
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SegmentedTabs<DigestTab>
                label="Parts of the Job Digest"
                idBase={tabsId}
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'jobs', label: 'Found Jobs', icon: BriefcaseBusiness },
                  { value: 'sources', label: 'Where to Look', icon: ListChecks },
                ]}
              />
              <SortControls {...{ jobs: found, sources: sourceBrowse }[tab].sortProps} />
            </div>
            <TabPanel idBase={tabsId} value={tab}>
              {tab === 'jobs' && (
                <FoundJobsPanel
                  found={found}
                  whenEmpty={whenEmpty(digest)}
                  isStudioBusy={isStudioBusy}
                  loadDetails={loadDetails}
                  onRead={({ id }) => openDialog({ form: 'posting', id })}
                  onOpenApplication={onOpenApplication}
                />
              )}
              {tab === 'sources' && (
                <SourcesPanel
                  sources={sources}
                  browse={sourceBrowse}
                  switches={switches}
                  onAdd={() => openDialog({ form: 'source' })}
                  onRemove={(source) => openDialog({ form: 'remove', source })}
                />
              )}
            </TabPanel>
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

      {digest && dialog && createPortal(renderDialog(digest, dialog), document.body)}
    </main>
  );
}
