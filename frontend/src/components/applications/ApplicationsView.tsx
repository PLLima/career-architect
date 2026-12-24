import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Application, SentDocument } from '../../api/applicationTypes';
import type { StudioApiClient } from '../../api/client';
import type { ArchivedDocumentsResponse } from '../../api/profileTypes';
import { useBrowse } from '../../hooks/useBrowse';
import { keptDraftOf } from '../../hooks/useKeptDraft';
import { announce } from '../../utils/announce';
import { situationOf, statusLabel } from '../../utils/applicationStatus';
import { countOf } from '../../utils/countOf';
import { errorMessage } from '../../utils/errorMessage';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { saveStoredRecord } from '../../utils/storedRecord';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { SortControls } from '../ui/SortControls';
import { type ApplicationAction, ApplicationCard } from './ApplicationCard';
import { APPLICATION_BROWSE, applicationText } from './applicationBrowse';
import { APPLICATION_DRAFT_KEY } from './applicationMeta';
import { DetailsDialog } from './DetailsDialog';
import { PostingDialog } from './PostingDialog';
import { StatusDialog } from './StatusDialog';

interface OpenDialog {
  action: ApplicationAction;
  id: string;
}

interface ApplicationsViewProps {
  api: StudioApiClient;
  /** Shown with its details, such as the one a document was just saved for. */
  initialId?: string | null;
  isStudioBusy: boolean;
  onWriteDocument: (application: Application, document: SentDocument) => void;
  onOpenStudio: () => void;
  onCountChange: (count: number) => void;
}

/** What the header says about all of them. */
function summaryOf(applications: readonly Application[]): string {
  const count = (situation: string) =>
    applications.filter(({ status }) => situationOf(status) === situation).length;
  return [
    countOf(applications.length, 'application'),
    `${count('mine')} waiting for you`,
    `${count('theirs')} waiting for an answer`,
    `${count('closed')} closed`,
  ].join(' • ');
}

/** The form that was open when the app ended, if there is one. */
function keptDialog(): OpenDialog | null {
  const kept = keptDraftOf(APPLICATION_DRAFT_KEY);
  return kept && (kept.kind === 'posting' || kept.kind === 'details')
    ? { action: kept.kind, id: kept.id }
    : null;
}

/** Every application: where it stands, what is next, and everything that belongs to it. */
export function ApplicationsView({
  api,
  initialId = null,
  isStudioBusy,
  onWriteDocument,
  onOpenStudio,
  onCountChange,
}: ApplicationsViewProps) {
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<ArchivedDocumentsResponse | null>(null);
  const [expandedId, setExpandedId] = useState(initialId);
  const [dialog, setDialog] = useState<OpenDialog | null>(keptDialog);
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoadError(null);
      try {
        const loaded = await api.fetchApplications(signal);
        setApplications(loaded);
        onCountChange(loaded.length);
      } catch (err) {
        if (!signal?.aborted) {
          setLoadError(errorMessage(err, 'Your applications could not be loaded.'));
        }
      }
    },
    [api, onCountChange],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isEditing = dialog?.action === 'details';
  useEffect(() => {
    if (isEditing && !documents) {
      // Without it, only the documents of the application can be chosen.
      void api.fetchArchivedDocuments().then(setDocuments, () => {});
    }
  }, [api, isEditing, documents]);

  const { pageItems, visible, sortProps, barProps, paginationProps } = useBrowse({
    items: applications ?? NO_APPLICATIONS,
    config: APPLICATION_BROWSE,
    ctx: null,
    searchText: applicationText,
  });

  const open = applications?.find(({ id }) => id === dialog?.id);

  const closeDialog = () => {
    setDialog(null);
    setError(null);
  };

  /** Saves a change; what was typed stays in its dialog when that fails. */
  const save = async (work: () => Promise<Application[]>, done: (now: Application[]) => string) => {
    setSaving(true);
    setError(null);
    try {
      const now = await work();
      setApplications(now);
      saveStoredRecord(APPLICATION_DRAFT_KEY, null);
      closeDialog();
      announce(done(now));
    } catch (err) {
      setError(errorMessage(err, 'The change could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const change = (id: string, work: () => Promise<Application>) =>
    save(
      async () => {
        const changed = await work();
        return (applications ?? []).map((other) => (other.id === id ? changed : other));
      },
      (now) => {
        const changed = now.find((other) => other.id === id);
        return changed ? `Saved. ${statusLabel(changed.status)}.` : 'Saved.';
      },
    );

  const remove = (id: string) =>
    save(
      async () => {
        await api.deleteApplication(id);
        const left = (applications ?? []).filter((other) => other.id !== id);
        onCountChange(left.length);
        return left;
      },
      () => 'Application deleted.',
    );

  const formProps = { isSaving, error, onClose: closeDialog };
  const previousStep = open?.history.at(-2);

  return (
    <main
      data-testid="applications-view"
      aria-label="Applications"
      className="flex-1 overflow-y-auto bg-surface-base px-4 py-5 sm:px-6"
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="min-w-0 flex-1 basis-60 space-y-1">
            <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
              Applications
            </h2>
            <p className="cursor-text select-text text-xs text-text-muted">
              {applications && applications.length > 0
                ? summaryOf(applications)
                : 'Every position and event you saved documents for, from the first document to the answer.'}
            </p>
          </div>
          <SortControls {...sortProps} />
        </header>

        {loadError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-danger"
          >
            <span className="cursor-text select-text">{loadError}</span>
            <button type="button" onClick={() => void load()} className={secondaryButtonClass}>
              Try Again
            </button>
          </div>
        ) : !applications ? (
          <p role="status" className="flex items-center gap-2 text-xs text-text-muted">
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            Loading your applications...
          </p>
        ) : applications.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-dashed border-border-subtle p-6 text-center">
            <p className="cursor-text select-text text-xs text-text-muted">
              No applications yet. Save a targeted resume, a cover letter or a networking handout,
              and its application appears here.
            </p>
            <button type="button" onClick={onOpenStudio} className={primaryButtonClass}>
              Open Document Studio
            </button>
          </div>
        ) : (
          <>
            <BrowseBar itemNoun="applications" {...barProps} />
            <div ref={listRef} className="space-y-2.5">
              {pageItems.map((application) => (
                <ApplicationCard
                  key={application.id}
                  application={application}
                  isExpanded={expandedId === application.id}
                  onToggle={() =>
                    setExpandedId((id) => (id === application.id ? null : application.id))
                  }
                  documentUrl={(collection, id) => api.getArchivedDocumentOpenUrl(collection, id)}
                  isStudioBusy={isStudioBusy}
                  onAction={(action) => {
                    setError(null);
                    setDialog({ action, id: application.id });
                  }}
                  onWriteDocument={(document) => onWriteDocument(application, document)}
                />
              ))}
              {visible.length === 0 && (
                <p className="cursor-text select-text rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                  No applications match your search and filters.
                </p>
              )}
            </div>
            {visible.length > PAGE_SIZE_OPTIONS[0] && (
              <PaginationControls
                label="Applications pages"
                itemNoun="applications"
                {...paginationProps}
                onPageChange={(page) => {
                  paginationProps.onPageChange(page);
                  listRef.current?.scrollIntoView?.({ block: 'start' });
                }}
              />
            )}
          </>
        )}
      </div>

      {open && dialog?.action === 'status' && (
        <StatusDialog
          {...formProps}
          application={open}
          onSave={(step) => void change(open.id, () => api.addApplicationStatus(open.id, step))}
        />
      )}
      {open && dialog?.action === 'posting' && (
        <PostingDialog
          {...formProps}
          application={open}
          onSave={(posting) =>
            void change(open.id, () => api.updateApplicationPosting(open.id, posting))
          }
        />
      )}
      {open && dialog?.action === 'details' && (
        <DetailsDialog
          {...formProps}
          application={open}
          documents={documents}
          onSave={(details) => void change(open.id, () => api.updateApplication(open.id, details))}
        />
      )}
      {open && previousStep && dialog?.action === 'undo' && (
        <ConfirmDialog
          title="Undo the last step?"
          confirmLabel="Undo Step"
          busy={isSaving}
          onConfirm={() => void change(open.id, () => api.undoApplicationStatus(open.id))}
          onCancel={closeDialog}
        >
          {error ?? (
            <>
              “{statusLabel(open.status)}” and its note are removed. The application is at “
              {statusLabel(previousStep)}” again.
            </>
          )}
        </ConfirmDialog>
      )}
      {open && dialog?.action === 'delete' && (
        <ConfirmDialog
          title="Delete this application?"
          confirmLabel="Delete Application"
          busy={isSaving}
          onConfirm={() => void remove(open.id)}
          onCancel={closeDialog}
        >
          {error ??
            `${open.posting.title}, ${open.posting.company}: its job posting, history, answers and notes are deleted for good. Its documents stay in Saved Documents.`}
        </ConfirmDialog>
      )}
    </main>
  );
}

const NO_APPLICATIONS: Application[] = [];
