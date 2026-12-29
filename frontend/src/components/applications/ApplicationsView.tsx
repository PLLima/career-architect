import { Loader2, Plus } from 'lucide-react';
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Application, NewApplication, SentDocument } from '../../api/applicationTypes';
import { ApiError, type StudioApiClient } from '../../api/client';
import type { ArchivedDocumentsResponse } from '../../api/profileTypes';
import { useBrowse } from '../../hooks/useBrowse';
import type { EnglishRun } from '../../hooks/useEnglishTexts';
import { forgetDraft, keptDraftOf } from '../../hooks/useKeptDraft';
import type { ReadLink } from '../../hooks/useLinkReader';
import type { MatchRun } from '../../hooks/useMatchChecks';
import { announce } from '../../utils/announce';
import { currentLabel, stepLabel } from '../../utils/applicationStatus';
import { errorMessage } from '../../utils/errorMessage';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { APPLICATION_FORMS } from '../../utils/unsavedForms';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { SortControls } from '../ui/SortControls';
import { AddApplicationDialog } from './AddApplicationDialog';
import { type ApplicationAction, ApplicationCard } from './ApplicationCard';
import { APPLICATION_BROWSE, SITUATION_FILTER, applicationText } from './applicationBrowse';
import { DetailsDialog } from './DetailsDialog';
import { PostingDialog } from './PostingDialog';
import { SituationFilter } from './SituationFilter';
import { StageOrderDialog } from './StageOrderDialog';
import { StatusDialog } from './StatusDialog';
import { APPLICATION_DRAFT_KEY } from '../../utils/workKeys';

interface OpenDialog {
  action: ApplicationAction | 'new';
  /** Empty for a new application. */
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
  /** The applications whose texts are being put in English, by ID, or how that went. */
  englishRuns: Readonly<Record<string, EnglishRun>>;
  /** The last one that got English texts. */
  englishResult: Application | null;
  onPutInEnglish: (id: string) => void;
  /** Has the standard form of its job posting written again. */
  onRenewForm: (application: Application) => void;
  onStopRenewal: (id: string) => void;
  /** The applications whose match is being checked, by ID, or why that did not work. */
  matchRuns: Readonly<Record<string, MatchRun>>;
  /** The last one whose match was checked. */
  matchResult: Application | null;
  onCheckMatch: (application: Application) => void;
  onStopMatch: (id: string) => void;
}

/** The form that was open when the app ended, if there is one. */
function keptDialog(): OpenDialog | null {
  const kept = keptDraftOf(APPLICATION_DRAFT_KEY);
  const action = APPLICATION_FORMS.find((form) => form === kept?.kind);
  return kept && action ? { action, id: kept.id } : null;
}

/** Shows what the service answered to a request that goes on when this view is left. */
function showResult(
  result: Application | null,
  setApplications: Dispatch<SetStateAction<Application[] | null>>,
) {
  if (result) {
    setApplications((shown) =>
      shown && shown.map((other) => (other.id === result.id ? result : other)),
    );
  }
}

/** Every application: where it stands, what is next, and everything that belongs to it. */
export function ApplicationsView({
  api,
  initialId = null,
  isStudioBusy,
  onWriteDocument,
  onOpenStudio,
  onCountChange,
  englishRuns,
  englishResult,
  onPutInEnglish,
  onRenewForm,
  onStopRenewal,
  matchRuns,
  matchResult,
  onCheckMatch,
  onStopMatch,
}: ApplicationsViewProps) {
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDraftLost, setDraftLost] = useState(false);
  const [documents, setDocuments] = useState<ArchivedDocumentsResponse | null>(null);
  const [documentsFailed, setDocumentsFailed] = useState(false);
  const [expandedId, setExpandedId] = useState(initialId);
  const [addedId, setAddedId] = useState<string | null>(null);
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
        const kept = keptDialog();
        const isNew = kept?.action === 'new' && !kept.id;
        if (kept && !isNew && !loaded.some(({ id }) => id === kept.id)) {
          forgetDraft(APPLICATION_DRAFT_KEY);
          setDraftLost(true);
        }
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

  // Each on its own: a later result of one must not bring back an older one of the other.
  useEffect(() => showResult(englishResult, setApplications), [englishResult]);
  useEffect(() => showResult(matchResult, setApplications), [matchResult]);

  // Asked again the next time the form opens, when it did not work.
  const needsDocuments = dialog?.action === 'details' && !documents;
  useEffect(() => {
    if (needsDocuments) {
      void api.fetchArchivedDocuments().then(setDocuments, () => setDocumentsFailed(true));
    }
  }, [api, needsDocuments]);

  // The new one can be anywhere in the list.
  useEffect(() => {
    if (addedId) {
      listRef.current
        ?.querySelector('[aria-expanded="true"]')
        ?.closest('article')
        ?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [addedId]);

  const { pageItems, visible, reveal, sortProps, barProps, paginationProps } = useBrowse({
    items: applications ?? NO_APPLICATIONS,
    config: APPLICATION_BROWSE,
    ctx: null,
    searchText: applicationText,
  });

  const open = applications?.find(({ id }) => id === dialog?.id);

  const openDialog = (action: OpenDialog['action'], id = '') => {
    setError(null);
    setDialog({ action, id });
  };
  const closeDialog = () => {
    setDialog(null);
    setError(null);
  };

  /** Saves a change and says what is `done`; what was typed stays in its dialog when that fails. */
  const save = async (work: () => Promise<Application[]>, done: (now: Application[]) => string) => {
    setSaving(true);
    setError(null);
    try {
      const now = await work();
      setApplications(now);
      forgetDraft(APPLICATION_DRAFT_KEY);
      closeDialog();
      announce(done(now));
    } catch (err) {
      setError(errorMessage(err, 'The change could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const change = (
    id: string,
    work: () => Promise<Application>,
    more: (changed: Application) => string = () => '',
  ) =>
    save(
      async () => {
        const changed = await work();
        return (applications ?? []).map((other) => (other.id === id ? changed : other));
      },
      (now) => {
        const changed = now.find((other) => other.id === id);
        return changed ? `Saved. ${currentLabel(changed)}.${more(changed)}` : 'Saved.';
      },
    );

  /** Says that the standard form of a posting belongs to its text as it is now. */
  const keepForm = async ({ id, posting }: Application) => {
    try {
      return await api.putApplicationInEnglish(id, {
        brief: posting.brief,
        brief_basis: posting.text_basis,
        replaces: posting.form_hash,
        texts: [],
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // What was changed meanwhile, in another window, is what the next answer is about.
        void load();
      }
      throw err;
    }
  };

  const add = (application: NewApplication) =>
    save(
      async () => {
        try {
          return [await api.addApplication(application), ...(applications ?? [])];
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) {
            // The one that is there already may have been added a moment ago, without an answer.
            void load();
          }
          throw err;
        }
      },
      (now) => {
        const [added] = now;
        reveal(added, now);
        setExpandedId(added.id);
        setAddedId(added.id);
        onCountChange(now.length);
        return `Application added. ${currentLabel(added)}.`;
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
  const readLink: ReadLink = (url, signal) => api.readLink(url, signal);

  return (
    <main
      data-testid="applications-view"
      aria-label="Applications"
      // `relative` keeps hidden texts inside, which would let the whole window be scrolled.
      className="relative flex-1 overflow-y-auto bg-surface-base px-4 py-5 sm:px-6"
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="min-w-0 flex-1 basis-60 space-y-1">
            <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
              Applications
            </h2>
            <p className="cursor-text select-text text-xs text-text-muted">
              Every position and event, from the first step to the answer. You can also add one by
              hand.
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <SortControls {...sortProps} />
            {applications && (
              <button
                type="button"
                onClick={() => openDialog('new')}
                className={`${secondaryButtonClass} h-8`}
              >
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                Add Application
              </button>
            )}
          </div>
        </header>

        {isDraftLost && (
          <p
            role="status"
            className="cursor-text select-text rounded-xl border border-border-subtle bg-surface-panel px-4 py-2.5 text-xs text-text-secondary"
          >
            The application you were changing no longer exists, so your unsaved changes are gone.
          </p>
        )}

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
              and its application appears here. Is there a test or an interview first? Then add the
              application by hand.
            </p>
            <button type="button" onClick={onOpenStudio} className={primaryButtonClass}>
              Open Document Studio
            </button>
          </div>
        ) : (
          <>
            <SituationFilter
              applications={applications}
              value={barProps.state.filters[SITUATION_FILTER] ?? ''}
              onChange={(situation) =>
                barProps.onChange({
                  ...barProps.state,
                  filters: { ...barProps.state.filters, [SITUATION_FILTER]: situation },
                })
              }
            />
            <BrowseBar
              itemNoun="applications"
              {...barProps}
              filters={barProps.filters.filter(({ def }) => def.key !== SITUATION_FILTER)}
            />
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
                  onAction={(action) => openDialog(action, application.id)}
                  onWriteDocument={(document) => onWriteDocument(application, document)}
                  english={englishRuns[application.id]}
                  onPutInEnglish={() => onPutInEnglish(application.id)}
                  onStopRenewal={() => onStopRenewal(application.id)}
                  matchRun={matchRuns[application.id]}
                  onCheckMatch={() => onCheckMatch(application)}
                  onStopMatch={() => onStopMatch(application.id)}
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

      {applications && dialog?.action === 'new' && (
        <AddApplicationDialog
          {...formProps}
          readLink={readLink}
          onSave={(application) => void add(application)}
        />
      )}
      {open && dialog?.action === 'status' && (
        <StatusDialog
          {...formProps}
          application={open}
          onSave={(step) => void change(open.id, () => api.addApplicationStatus(open.id, step))}
        />
      )}
      {open && dialog?.action === 'stages' && (
        <StageOrderDialog
          {...formProps}
          application={open}
          onSave={(stages) => void change(open.id, () => api.updateStageOrder(open.id, stages))}
        />
      )}
      {open && dialog?.action === 'posting' && (
        <PostingDialog
          {...formProps}
          readLink={readLink}
          application={open}
          onSave={(posting) =>
            void change(
              open.id,
              () => api.updateApplicationPosting(open.id, posting),
              // Shown far from the button that has the focus now.
              ({ posting: { is_brief_outdated: isOutdated } }) =>
                isOutdated ? ' The standard form of the job posting is out of date.' : '',
            )
          }
        />
      )}
      {open && dialog?.action === 'renewal' && (
        <ConfirmDialog
          title="Write the standard form again?"
          confirmLabel="Write It Again"
          onConfirm={() => {
            closeDialog();
            onRenewForm(open);
          }}
          onCancel={closeDialog}
        >
          The AI writes it from the text of the job posting as it is now. The new form replaces the
          old one, together with every correction you made to it by hand.
        </ConfirmDialog>
      )}
      {open && dialog?.action === 'fits' && (
        <ConfirmDialog
          title="Does the standard form still fit?"
          confirmLabel="It Still Fits"
          busy={isSaving}
          onConfirm={() => void change(open.id, () => keepForm(open))}
          onCancel={closeDialog}
        >
          {error ??
            'The form stays as it is, and is no longer shown as out of date until the text changes again. This is right when the change of the text left every fact as it was, such as a corrected typo.'}
        </ConfirmDialog>
      )}
      {open && dialog?.action === 'details' && (
        <DetailsDialog
          {...formProps}
          application={open}
          documents={documents}
          documentsFailed={documentsFailed}
          onSave={(details) => void change(open.id, () => api.updateApplication(open.id, details))}
        />
      )}
      {open && open.history.length > 1 && dialog?.action === 'undo' && (
        <ConfirmDialog
          title="Undo the last step?"
          confirmLabel="Undo Step"
          busy={isSaving}
          onConfirm={() => void change(open.id, () => api.undoApplicationStatus(open.id))}
          onCancel={closeDialog}
        >
          {error ?? (
            <>
              “{currentLabel(open)}” and its note are removed. The application is at “
              {stepLabel(open.history, open.history.length - 2)}” again.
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
