import { FileText, Loader2, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countOf } from './utils/countOf';
import { listOf } from './utils/listOf';
import type { AppView } from './appViews';
import type { Application, SentDocument } from './api/applicationTypes';
import { StudioApiClient, studioApi } from './api/client';
import type {
  DocumentArchiveCollection,
  ProfessionalProfile,
  ProfileSectionCounts,
} from './api/profileTypes';
import type {
  ClarificationQuestion,
  CompileResponse,
  DocumentType,
  GeminiTier,
  LLMProvider,
  LanguageCode,
  PipelineStatusEvent,
  SaveDocumentResponse,
  StrategyResolution,
  StreamEvent,
} from './api/types';
import { ApplicationsView } from './components/applications/ApplicationsView';
import { ClarificationDialog } from './components/ClarificationDialog';
import { CloseGuard } from './components/CloseGuard';
import { CareerDatabaseView } from './components/database/CareerDatabaseView';
import type { BaselineRebuildStrategy } from './components/database/baselineImpact';
import type { DatabaseNavKey } from './components/database/sectionMeta';
import { DigestView } from './components/digest/DigestView';
import { ErrorAlertBanner } from './components/ErrorAlertBanner';
import { MultimodalIntakeView } from './components/intake/MultimodalIntakeView';
import { JobConfigSidebar } from './components/JobConfigSidebar';
import { MainMenuHome } from './components/MainMenuHome';
import type { DocumentTab } from './components/DocumentSwitcher';
import { RestoredWorkNotice } from './components/RestoredWorkNotice';
import { StrategyBanner } from './components/StrategyBanner';
import { UnsavedFormsNotices } from './components/UnsavedFormsNotices';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { StudioHeader } from './components/StudioHeader';
import { WorkspaceBanners } from './components/WorkspaceBanners';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { FileDropLayer } from './components/ui/FileDropLayer';
import { WorkspaceContent } from './components/WorkspaceContent';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { isAttachmentPending, needsProcessing, useAttachmentList } from './hooks/useAttachmentList';
import { useAppNavigation } from './hooks/useAppNavigation';
import { useEarlierResume } from './hooks/useEarlierResume';
import { useStartingResumes } from './hooks/useStartingResumes';
import { useClearableInputs } from './hooks/useClearableInputs';
import { useKeptAttachments } from './hooks/useKeptAttachments';
import { useAttachedLinks } from './hooks/useLinkReader';
import { useKeptCopy } from './hooks/useKeptCopy';
import { useStudioHealth } from './hooks/useStudioHealth';
import { useEnglishTexts } from './hooks/useEnglishTexts';
import { useJobDigest } from './hooks/useJobDigest';
import { useOverview } from './hooks/useOverview';
import { useMatchChecks } from './hooks/useMatchChecks';
import { useExternalLinks } from './hooks/useExternalLinks';
import { useSystemTheme } from './hooks/useSystemTheme';
import { followFieldEdits } from './utils/fieldHistory';
import { fileToDataUrl } from './utils/fileEncoding';
import {
  composeJobContext,
  fillMissingJobFields,
  processJobContextAttachments,
} from './utils/jobContextAttachments';
import {
  ALL_BASELINE_LANGUAGES,
  type StudioFormState,
  applicationIdOf,
  getMissingRequiredFields,
} from './utils/formValidation';
import { buildDefaultFixFeedback } from './utils/latexDiagnostics';
import {
  type LocalExportResult,
  exportArtifactsLocally,
  extractPdfFilename,
} from './utils/localExport';
import {
  type ExecutionOverride,
  type RetryExecutor,
  buildGenerateRequest as buildStudioGenerateRequest,
  resolveTargetSlotsForForm,
} from './utils/studioRequests';
import { advanceProgress } from './utils/runProgress';
import {
  type StudioRun,
  documentsLeft,
  finishedWork,
  hasLatex,
  hasText,
  runKey,
} from './utils/studioRun';
import {
  type BatchSaveSummary,
  type CategoryWorkspace,
  type CompactPane,
  type DocumentSlotState,
  type ProcessItemStatus,
  type SplitMode,
  type WorkspaceCategory,
  type WorkspaceSlotKey,
  type WorkspaceTab,
  baselineSlotKey,
  createEmptyDocSlot,
  createInitialWorkspaces,
  getCategoryEmptyCopy,
  getSlotDisplayLabel,
  getSlotLanguage,
  getWorkspaceCategory,
  isBaselineSlot,
  workspaceHasOutput,
} from './utils/workspaceState';
import {
  collectUnsavedDocuments,
  hasJobDetails,
  restoreStudio,
  withoutJobDetails,
} from './utils/unsavedDocuments';
import { announce, announcementRegion } from './utils/announce';
import { formForApplication } from './utils/applicationForm';
import {
  applicationContext,
  documentDetails,
  targetOf,
  withApplication,
} from './utils/documentDetails';
import { isJobFinished, isTypedFor } from './utils/finishedInputs';
import { canKeepEntries, keepsEntries } from './utils/earlierResume';
import { canStartFrom } from './utils/startingResumes';
import { errorMessage } from './utils/errorMessage';
import { keepAttachments } from './utils/keptAttachments';
import { isReadingLink } from './utils/pastedLinks';
import { saveStoredRecord } from './utils/storedRecord';
import { goesOn } from './utils/workAge';
import type { UnsavedForms } from './utils/unsavedForms';
import { handleTabListKeys } from './utils/tabListKeys';
import { UNSAVED_DOCUMENTS_KEY, UNSAVED_INTAKE_KEY } from './utils/workKeys';

/** Where a document stands when nothing is done with it any more. */
const restingStatus = (doc: DocumentSlotState): ProcessItemStatus =>
  hasLatex(doc) ? 'ready' : 'idle';

interface AppProps {
  api?: StudioApiClient;
  initialView?: AppView;
}

/** Views where AI inference (Cloud Gemini / Local Ollama) is active. */
const AI_ENABLED_VIEWS = new Set<AppView>(['studio', 'intake']);

export function App({ api = studioApi, initialView = 'home' }: AppProps) {
  useExternalLinks();
  const isDark = useSystemTheme();
  const [activeView, setActiveView] = useState<AppView>(initialView);
  // The Career Database section last open, reopened when the user comes back.
  const [databaseSection, setDatabaseSection] = useState<DatabaseNavKey>('core');
  const [documentsCollection, setDocumentsCollection] =
    useState<DocumentArchiveCollection>('resumes');
  // The application a document was just saved for.
  const [openApplicationId, setOpenApplicationId] = useState<string | null>(null);
  // An application to write another document for, while its question is open.
  const [nextDocument, setNextDocument] = useState<Partial<StudioFormState> | null>(null);
  const [profileSummary, setProfileSummary] =
    useState<ProfessionalProfile | null>(null);
  const [profileCounts, setProfileCounts] =
    useState<ProfileSectionCounts | null>(null);

  const handleOpenDatabase = useCallback((section?: DatabaseNavKey) => {
    if (section) {
      setDatabaseSection(section);
    }
    setActiveView('database');
  }, []);

  const handleOpenSavedDocuments = useCallback(
    (collection: DocumentArchiveCollection) => {
      setDocumentsCollection(collection);
      handleOpenDatabase('documents');
    },
    [handleOpenDatabase],
  );

  const handleOpenApplication = (id: string) => {
    setOpenApplicationId(id);
    setActiveView('applications');
  };

  const english = useEnglishTexts(api);
  const matches = useMatchChecks(api, english.write);
  const handleApplicationCount = useCallback((applications: number) => {
    setProfileCounts((counts) => counts && { ...counts, applications });
  }, []);
  // Lives here, because a look for jobs goes on in the other views.
  const jobDigest = useJobDigest(api, activeView === 'digest');
  const handleApplicationAdded = () =>
    void api.fetchApplications().then(
      ({ length }) => handleApplicationCount(length),
      () => {
        // The number on the Main Menu is right again when the applications are opened.
      },
    );

  const handleOpenRestored = () => {
    openView('studio');
    // Documents are in the workspace, the details of a position in the form.
    setCompactPane(restored.count > 0 ? 'workspace' : 'config');
  };

  const handleRequestBaselineRebuild = (strategy: BaselineRebuildStrategy) => {
    openView('studio');
    setForm((prev) => ({
      ...prev,
      workflowMode: 'baseline',
      baselineStrategy: strategy,
      baselineLanguages: [...ALL_BASELINE_LANGUAGES],
      keepEntries: undefined,
    }));
    setCompactPane('config');
  };

  const handleProfileSynced = useCallback(
    (profile: ProfessionalProfile, counts: ProfileSectionCounts) => {
      setProfileSummary(profile);
      setProfileCounts(counts);
    },
    [],
  );
  const {
    health,
    healthError,
    checkingHealth,
    provider,
    loadHealth,
    handleProviderChange,
  } = useStudioHealth(api);

  useEffect(() => followFieldEdits(document), []);

  // Loaded once the background service answers: it may still be starting
  // when the window opens.
  const backendAnswered = health !== null;
  const overview = useOverview(api, backendAnswered && activeView === 'home');
  useEffect(() => {
    let active = true;
    if (!backendAnswered || typeof api.fetchProfile !== 'function') {
      return undefined;
    }
    void api
      .fetchProfile()
      .then((resp) => {
        if (!active || !resp?.profile) {
          return;
        }
        setProfileSummary(resp.profile);
        setProfileCounts(resp.counts);
      })
      .catch(() => {
        // Profile summary on Main Menu is best-effort; full diagnostics appear in Career Database.
      });
    return () => {
      active = false;
    };
  }, [api, backendAnswered]);

  const [restored] = useState(restoreStudio);
  const [studioGoesOn] = useState(() => goesOn(UNSAVED_DOCUMENTS_KEY));
  // Said until it is dismissed, discarded, or work in that view goes on.
  const [isStudioBack, setIsStudioBack] = useState(true);
  const [intakeBack, setIntakeBack] = useState<string[]>([]);
  const [dismissedForms, setDismissedForms] = useState<readonly UnsavedForms['place'][]>([]);
  // Another number starts the Career Intake again, empty.
  const [intakeNumber, setIntakeNumber] = useState(0);
  const [form, setForm] = useState<StudioFormState>(restored.form);
  const activeCategory = getWorkspaceCategory(form);
  const [workspaces, setWorkspaces] = useState<
    Record<WorkspaceCategory, CategoryWorkspace>
  >(restored.workspaces);
  const [splitMode, setSplitMode] = useState<SplitMode>('split');
  const [compactPane, setCompactPane] = useState<CompactPane>('config');
  const [isBusy, setIsBusy] = useState(false);
  const earlierResume = useEarlierResume(
    api,
    activeView === 'studio' && canKeepEntries(form),
    isBusy,
  );
  const startingResumes = useStartingResumes(
    api,
    activeView === 'studio' && canStartFrom(form),
    isBusy,
    form,
  );
  // Count (not flag) of running context imports, so a Free Tier retry and the
  // sidebar's import queue never clear each other's "importing" state.
  const [activeImportCount, setActiveImportCount] = useState(0);
  const isProcessingAttachments = activeImportCount > 0;
  // Job Description & Context attachments, read when Generate is clicked.
  const jdAttachments = useAttachmentList();
  // The links in it, read when somebody asks for it.
  const jdLinks = useAttachedLinks(
    jdAttachments,
    (url, signal) => api.readLink(url, signal),
    'processed',
  );
  const { clearedBy, isWanted, clearInputs, clearFinished, undoClear, forgetCleared } =
    useClearableInputs([form, setForm], [workspaces, setWorkspaces], jdAttachments);
  const beginContextImport = () => setActiveImportCount((count) => count + 1);
  const endContextImport = () =>
    setActiveImportCount((count) => Math.max(0, count - 1));

  const [professionalId, setProfessionalId] = useState<string | null>(null);
  const [pendingClarification, setPendingClarification] = useState<{
    questions: ClarificationQuestion[];
    /** The form (with attachment context) the questions were asked for. */
    form: StudioFormState;
  } | null>(null);

  const activeWs = workspaces[activeCategory];
  // For what goes on after its page was drawn, such as a retry of a failed run.
  const workspacesRef = useRef(workspaces);
  useEffect(() => {
    workspacesRef.current = workspaces;
  }, [workspaces]);
  const {
    docs,
    activeSlot,
    activeTab,
    activeBatchSlots,
    strategyResolution,
    statusMessage,
    progress,
    errorBanner,
    errorGeminiTier,
    activeGeminiTier,
    hasRetryAction,
    batchSaveSummary,
    localExportSummary,
  } = activeWs;

  const abortRef = useRef<AbortController | null>(null);
  const activeCategoryRef = useRef<WorkspaceCategory>(activeCategory);
  const runningCategoryRef = useRef<WorkspaceCategory>(activeCategory);
  const activeSlotRef = useRef<WorkspaceSlotKey>(activeSlot);
  const workflowModeRef = useRef(form.workflowMode);
  const activeBatchRef = useRef<WorkspaceSlotKey[]>(activeBatchSlots);
  const userPinnedSlotRef = useRef(false);
  const runningSlotRef = useRef<WorkspaceSlotKey | null>(null);
  const isBusyRef = useRef(false);
  const runningExecRef = useRef<{
    provider: LLMProvider;
    geminiTier: GeminiTier | null;
  }>({ provider: 'gemini', geminiTier: 'paid' });
  const activeRetryRef = useRef<RetryExecutor | null>(null);
  const failedRetryMapRef = useRef<
    Record<WorkspaceCategory, RetryExecutor | null>
  >({
    targeted: null,
    networking: null,
    generalist: null,
    master: null,
  });

  useEffect(() => {
    activeCategoryRef.current = activeCategory;
  }, [activeCategory]);

  useEffect(() => {
    activeSlotRef.current = activeSlot;
  }, [activeSlot]);

  useEffect(() => {
    workflowModeRef.current = form.workflowMode;
  }, [form.workflowMode]);

  useEffect(() => {
    activeBatchRef.current = activeBatchSlots;
  }, [activeBatchSlots]);

  useEffect(() => {
    isBusyRef.current = isBusy;
  }, [isBusy]);

  const targetCategory = useCallback(
    () =>
      isBusyRef.current
        ? runningCategoryRef.current
        : activeCategoryRef.current,
    [],
  );

  const updateWorkspace = useCallback(
    (
      category: WorkspaceCategory,
      updater: (prev: CategoryWorkspace) => CategoryWorkspace,
    ) => {
      setWorkspaces((prev) => ({
        ...prev,
        [category]: updater(prev[category]),
      }));
    },
    [],
  );

  const setActiveSlot = useCallback(
    (slot: WorkspaceSlotKey) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        activeSlot: slot,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setActiveTab = useCallback(
    (tab: WorkspaceTab) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        activeTab: tab,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setActiveBatchSlots = useCallback(
    (slots: WorkspaceSlotKey[]) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        activeBatchSlots: slots,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setStrategyResolution = useCallback(
    (resolution: StrategyResolution | null) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        strategyResolution: resolution,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setResolvedRole = useCallback(
    (role: string) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        resolvedRole: role,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  /** Show what a run reports: its message, and its step when it numbers them. */
  const showRunStatus = useCallback(
    (status: PipelineStatusEvent) => {
      const now = Date.now();
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        statusMessage: status.message,
        progress: advanceProgress(prev.progress, status, now),
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const clearProgress = useCallback(() => {
    updateWorkspace(targetCategory(), (prev) => ({ ...prev, progress: null }));
  }, [targetCategory, updateWorkspace]);

  const setStatusMessage = useCallback(
    (message: string | null) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        statusMessage: message,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setWorkspaceGeminiTier = useCallback(
    (tier: GeminiTier) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        activeGeminiTier: tier,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const handleStudioProviderChange = useCallback(
    (next: LLMProvider) => {
      setWorkspaces((prev) => ({
        targeted: { ...prev.targeted, activeGeminiTier: 'paid' },
        networking: { ...prev.networking, activeGeminiTier: 'paid' },
        generalist: { ...prev.generalist, activeGeminiTier: 'paid' },
        master: { ...prev.master, activeGeminiTier: 'paid' },
      }));
      handleProviderChange(next);
    },
    [handleProviderChange],
  );

  const resolveFollowUpExec = (
    execOverride?: ExecutionOverride,
  ): ExecutionOverride | undefined => {
    if (execOverride) {
      return execOverride;
    }
    if (provider === 'gemini' && activeGeminiTier === 'free') {
      return { provider: 'gemini', geminiTier: 'free' };
    }
    return undefined;
  };

  const setErrorBanner = useCallback(
    (
      message: string | null,
      meta?: {
        geminiTier?: GeminiTier | null;
        retryAction?: RetryExecutor | null;
      },
    ) => {
      const cat = targetCategory();
      const resolvedRetry =
        message === null
          ? null
          : meta?.retryAction !== undefined
            ? meta.retryAction
            : activeRetryRef.current;
      const resolvedTier =
        message === null
          ? null
          : meta?.geminiTier !== undefined
            ? meta.geminiTier
            : runningExecRef.current.geminiTier;
      failedRetryMapRef.current[cat] = resolvedRetry;
      updateWorkspace(cat, (prev) => ({
        ...prev,
        errorBanner: message,
        errorGeminiTier: resolvedTier,
        hasRetryAction: Boolean(resolvedRetry),
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setBatchSaveSummary = useCallback(
    (summary: BatchSaveSummary | null) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        batchSaveSummary: summary,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setLocalExportSummary = useCallback(
    (summary: LocalExportResult | null) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        localExportSummary: summary,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setDocs = useCallback(
    (
      updater: (
        prev: Record<WorkspaceSlotKey, DocumentSlotState>,
      ) => Record<WorkspaceSlotKey, DocumentSlotState>,
    ) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        docs: updater(prev.docs),
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const updateDoc = useCallback(
    (
      slotKey: WorkspaceSlotKey,
      updater: (prev: DocumentSlotState) => DocumentSlotState,
    ) => {
      setDocs((prev) => ({
        ...prev,
        [slotKey]: updater(prev[slotKey]),
      }));
    },
    [setDocs],
  );

  const handleFormChange = (patch: Partial<StudioFormState>) => {
    const next: StudioFormState = { ...form, ...patch };
    const nextCategory = getWorkspaceCategory(next);
    setForm(next);
    activeCategoryRef.current = nextCategory;
    workflowModeRef.current = next.workflowMode;

    // Preserve each category's workspace intact when switching categories;
    // only normalize activeSlot within the active category if needed.
    if (nextCategory !== activeCategory) {
      return;
    }

    if (next.workflowMode === 'baseline') {
      const activeLang = isBaselineSlot(activeSlot)
        ? getSlotLanguage(activeSlot, 'en')
        : null;
      if (!activeLang || !next.baselineLanguages.includes(activeLang)) {
        updateWorkspace(nextCategory, (prev) => ({
          ...prev,
          activeSlot: baselineSlotKey(next.baselineLanguages[0] ?? 'en'),
        }));
      }
      return;
    }

    if (next.includeResume && !next.includeCoverLetter) {
      updateWorkspace(nextCategory, (prev) => ({ ...prev, activeSlot: 'resume' }));
    } else if (!next.includeResume && next.includeCoverLetter) {
      updateWorkspace(nextCategory, (prev) => ({
        ...prev,
        activeSlot: 'cover_letter',
      }));
    } else if (isBaselineSlot(activeSlot)) {
      updateWorkspace(nextCategory, (prev) => ({ ...prev, activeSlot: 'resume' }));
    }
  };

  const detailsOf = (slot: WorkspaceSlotKey, doc: DocumentSlotState = docs[slot]) =>
    documentDetails(slot, doc, activeWs, form);
  const activeDetails = detailsOf(activeSlot);
  const activeDocType = activeDetails.document_type;
  const activeSlotLanguage = activeDetails.language;

  const applyCompileOutcome = useCallback(
    (slotKey: WorkspaceSlotKey, result: CompileResponse | null) => {
      updateDoc(slotKey, (prev) => {
        if (!result) {
          return { ...prev, compileResult: null };
        }
        const artifactChanged =
          prev.savedArtifactId !== null &&
          result.artifact_id !== prev.savedArtifactId;
        const suggestedFix = buildDefaultFixFeedback(result);
        return {
          ...prev,
          compileResult: result,
          latexCode: result.sanitized_latex,
          saveResult: artifactChanged ? null : prev.saveResult,
          savedArtifactId: artifactChanged ? null : prev.savedArtifactId,
          fixFeedback: suggestedFix || prev.fixFeedback,
        };
      });
    },
    [updateDoc],
  );

  const buildGenerateRequest = (
    sourceForm: StudioFormState,
    clarificationBlock = '',
    execOverride?: ExecutionOverride,
  ) =>
    buildStudioGenerateRequest(
      { ...sourceForm, keepEntries: keepsEntries(sourceForm, earlierResume.resume) },
      provider,
      { clarificationBlock, execOverride },
    );

  // What the form and the attachments that were read ask for, without the model.
  const hasUnreadAttachments =
    isReadingLink(jdLinks) ||
    jdAttachments.items.some((item) => needsProcessing(item) || isAttachmentPending(item));
  const requestKeyOf = (workflowMode: StudioFormState['workflowMode']) =>
    runKey(
      buildGenerateRequest({
        ...form,
        workflowMode,
        jobDescription: composeJobContext(form, jdAttachments.items),
      }),
    );
  // What is typed and attached is needed until everything it asked for is published.
  const isFinished =
    !isWanted &&
    !hasUnreadAttachments &&
    isJobFinished(
      workspaces,
      form.networkingHandout ? 'networking' : 'targeted',
      requestKeyOf('application'),
    );
  useKeptCopy(
    UNSAVED_DOCUMENTS_KEY,
    useMemo(
      () => collectUnsavedDocuments(form, workspaces, isFinished),
      [form, workspaces, isFinished],
    ),
  );
  const attachmentsBack = useKeptAttachments('studio', jdAttachments, isFinished);
  const studioBack = isStudioBack
    ? [
        ...(restored.count > 0 ? [countOf(restored.count, 'unpublished document')] : []),
        ...(hasJobDetails(restored.form) && !clearedBy ? ['the job details'] : []),
        ...(clearedBy ? [] : attachmentsBack),
      ]
    : [];

  const discardStudio = () => {
    setWorkspaces(createInitialWorkspaces());
    setForm(withoutJobDetails);
    jdAttachments.clear();
    forgetCleared();
    setIsStudioBack(false);
  };

  /** Open a view. The Studio starts afresh once everything in it is published. */
  const openView = (view: AppView) => {
    const isReturning = view === 'studio' && activeView !== 'studio';
    const isIdle = !isBusy && !isProcessingAttachments && !pendingClarification;
    if (isReturning && isIdle && clearFinished(isFinished)) {
      announce('Cleared after publishing');
    }
    setOpenApplicationId(null);
    setActiveView(view);
  };

  /** Describes another position in the Studio; what was there can be brought back. */
  const fillStudio = (position: Partial<StudioFormState>) => {
    if (!clearFinished(isFinished)) {
      clearInputs();
    }
    setForm((prev) => ({ ...prev, ...position }));
    setCompactPane('config');
    setNextDocument(null);
    setActiveView('studio');
  };

  const handleWriteForApplication = (application: Application, document: SentDocument) => {
    const position = formForApplication(application, document);
    const isInUse = hasJobDetails(form) || jdAttachments.items.length > 0;
    if (isInUse && !isFinished) {
      setNextDocument(position);
    } else {
      fillStudio(position);
    }
  };
  const { shortcutsOpen, openShortcuts, closeShortcuts, singleKeys, changeSingleKeys } =
    useAppNavigation(activeView, openView);

  const discardIntake = () => {
    saveStoredRecord(UNSAVED_INTAKE_KEY, null);
    // The empty view reads what is kept, so the files go first.
    void keepAttachments('intake', []);
    setIntakeBack([]);
    setIntakeNumber((number) => number + 1);
  };

  const beginExecTracking = (
    execOverride?: ExecutionOverride,
    retryAction: RetryExecutor | null = null,
  ): { activeProvider: LLMProvider; activeTier: GeminiTier | null } => {
    const activeProvider = execOverride?.provider ?? provider;
    const activeTier: GeminiTier | null =
      activeProvider === 'gemini'
        ? (execOverride?.geminiTier ?? 'paid')
        : null;
    runningExecRef.current = { provider: activeProvider, geminiTier: activeTier };
    activeRetryRef.current = retryAction;
    return { activeProvider, activeTier };
  };

  const startOperation = (): AbortController => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    runningCategoryRef.current = activeCategoryRef.current;
    isBusyRef.current = true;
    setIsStudioBack(false);
    if (isTypedFor(runningCategoryRef.current)) {
      forgetCleared();
    }
    userPinnedSlotRef.current = false;
    runningSlotRef.current = null;
    activeRetryRef.current = null;
    setIsBusy(true);
    clearProgress();
    setErrorBanner(null);
    setBatchSaveSummary(null);
    setLocalExportSummary(null);
    return controller;
  };

  const finishOperation = (resetTracking = true) => {
    if (resetTracking) {
      userPinnedSlotRef.current = false;
      runningSlotRef.current = null;
    }
    clearProgress();
    isBusyRef.current = false;
    setIsBusy(false);
  };

  const focusSlot = (slot: WorkspaceSlotKey) => {
    runningSlotRef.current = slot;
    if (!userPinnedSlotRef.current) {
      setActiveSlot(slot);
    }
  };

  const focusTab = (tab: WorkspaceTab) => {
    if (!userPinnedSlotRef.current) {
      setActiveTab(tab);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDocs((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next) as WorkspaceSlotKey[]) {
        if (next[key].status === 'queued' || next[key].status === 'running') {
          next[key] = { ...next[key], status: restingStatus(next[key]) };
        }
      }
      return next;
    });
    setStatusMessage('Stopped.');
    finishOperation(true);
    setActiveImportCount(0);
  };

  const markActiveBatchFailed = (
    fallbackStatus: string,
    errorDetail?: string,
  ) => {
    setDocs((prev) => {
      const next = { ...prev };
      let markedRunning = false;
      const attachRepairHint = (slot: DocumentSlotState): DocumentSlotState => ({
        ...slot,
        status: 'error',
        fixFeedback:
          !slot.fixFeedback.trim() &&
          slot.latexCode.trim().length > 0 &&
          errorDetail
            ? `Fix compilation error: ${errorDetail}`
            : slot.fixFeedback,
      });
      for (const key of Object.keys(next) as WorkspaceSlotKey[]) {
        if (next[key].status === 'running') {
          next[key] = attachRepairHint(next[key]);
          markedRunning = true;
        } else if (next[key].status === 'queued') {
          next[key] = { ...next[key], status: restingStatus(next[key]) };
        }
      }
      if (!markedRunning) {
        const current = activeSlotRef.current;
        if (next[current] && next[current].status === 'idle') {
          next[current] = attachRepairHint(next[current]);
        }
      }
      return next;
    });
    setStatusMessage(fallbackStatus);
  };

  /**
   * Read the job context attachments that are new since the last run (one
   * request at a time), fill an empty Job Title / Company / Country from
   * screenshots, and return the form to generate from: the typed context
   * plus every attachment's text. Returns `null` when an attachment failed;
   * its chip then offers Retry, and a quota error offers the Free Tier.
   */
  const prepareJobContext = async (
    execOverride?: ExecutionOverride,
  ): Promise<StudioFormState | null> => {
    if (form.workflowMode === 'baseline') {
      return form;
    }
    if (jdAttachments.getItems().some((item) => item.phase === 'attaching')) {
      setErrorBanner('Wait for the attachments to finish attaching, then generate again.');
      return null;
    }
    if (isReadingLink(jdLinks)) {
      setErrorBanner('Wait for the page of the link, or stop reading it, then generate again.');
      return null;
    }
    let prepared = form;
    if (jdAttachments.getItems().some(needsProcessing)) {
      const { activeProvider, activeTier } = beginExecTracking(execOverride, (nextOverride) => {
        void handleRunFullPipeline(nextOverride);
      });
      const freeTierPatch: { gemini_tier?: 'free' } =
        activeTier === 'free' ? { gemini_tier: 'free' } : {};
      beginContextImport();
      setErrorBanner(null);
      setStatusMessage(
        activeTier === 'free'
          ? 'Retrying attachment extraction with the Gemini Free Tier...'
          : 'Reading attachments...',
      );
      try {
        const outcome = await processJobContextAttachments(jdAttachments, {
          extractImages: (request) =>
            api.extractJdFromImages({ ...request, provider: activeProvider, ...freeTierPatch }),
          extractPdfText: async (file) =>
            api.extractTextFromFile({
              filename: file.name,
              content_base64: await fileToDataUrl(file),
            }),
        });
        prepared = fillMissingJobFields(form, outcome.fields);
        if (prepared !== form) {
          setForm(prepared);
        }
        if (outcome.failures.length > 0) {
          setStatusMessage('Some attachments could not be read.');
          setErrorBanner(
            `${outcome.failures.join(' ')} Retry or remove them, then generate again.`,
          );
          void loadHealth();
          return null;
        }
      } finally {
        endContextImport();
      }
    }
    return {
      ...prepared,
      jobDescription: composeJobContext(prepared, jdAttachments.getItems()),
    };
  };

  const resolveEventSlot = (
    docType?: DocumentType,
    language?: LanguageCode,
  ): WorkspaceSlotKey => {
    if (workflowModeRef.current === 'baseline') {
      if (language) {
        return baselineSlotKey(language);
      }
      return isBaselineSlot(activeSlotRef.current)
        ? activeSlotRef.current
        : 'baseline:en';
    }
    if (docType) {
      return docType;
    }
    return isBaselineSlot(activeSlotRef.current)
      ? 'resume'
      : activeSlotRef.current;
  };

  const handleStreamEvent = (evt: StreamEvent) => {
    if (evt.event === 'status') {
      if (evt.data.document_type || evt.data.language) {
        const targetSlot = resolveEventSlot(
          evt.data.document_type,
          evt.data.language,
        );
        focusSlot(targetSlot);
        updateDoc(targetSlot, (prev) => ({
          ...prev,
          status:
            prev.status === 'ready' || prev.status === 'error'
              ? prev.status
              : 'running',
        }));
      }
      showRunStatus(evt.data);
    } else if (evt.event === 'strategy') {
      setStrategyResolution(evt.data);
      const firstSlot = activeBatchRef.current[0];
      if (firstSlot) {
        updateDoc(firstSlot, (prev) => ({
          ...prev,
          strategyResolution: prev.strategyResolution ?? evt.data,
        }));
      }
    } else if (evt.event === 'blueprint') {
      const targetSlot = resolveEventSlot(
        evt.data.document_type,
        evt.data.language,
      );
      setProfessionalId(evt.data.professional_id);
      setResolvedRole(evt.data.resolved_role);
      if (evt.data.strategy_resolution) {
        setStrategyResolution(evt.data.strategy_resolution);
      }
      focusSlot(targetSlot);
      updateDoc(targetSlot, (prev) => ({
        ...prev,
        status: 'running',
        strategyResolution:
          evt.data.strategy_resolution ?? prev.strategyResolution,
        blueprint: evt.data.blueprint,
        entryIds: evt.data.entry_ids ?? [],
        saveResult: null,
      }));
    } else if (evt.event === 'latex') {
      const targetSlot = resolveEventSlot(
        evt.data.document_type,
        evt.data.language,
      );
      focusSlot(targetSlot);
      updateDoc(targetSlot, (prev) => ({
        ...prev,
        status: 'running',
        latexCode: evt.data.latex_code,
      }));
      focusTab('latex');
    } else if (evt.event === 'compiled') {
      const targetSlot = resolveEventSlot(
        evt.data.document_type,
        evt.data.language,
      );
      focusSlot(targetSlot);
      applyCompileOutcome(targetSlot, evt.data);
      updateDoc(targetSlot, (prev) => ({
        ...prev,
        status: evt.data.success ? 'ready' : 'error',
      }));
      focusTab('latex');
    } else if (evt.event === 'done') {
      completeRun();
      const firstSlot = activeBatchRef.current[0];
      if (firstSlot && !userPinnedSlotRef.current) {
        setActiveSlot(firstSlot);
      }
      const langCount = evt.data.languages?.length ?? 1;
      const generatedBoth = (evt.data.document_types?.length ?? 0) > 1;
      if (evt.data.success) {
        if (langCount > 1 && evt.data.languages) {
          setStatusMessage(
            `Compiled ${evt.data.languages.map((l) => l.toUpperCase()).join(', ')} PDFs.`,
          );
        } else {
          setStatusMessage(
            generatedBoth
              ? 'Resume and Cover Letter compiled to PDF.'
              : 'Pipeline completed and compiled to PDF.',
          );
        }
      } else {
        setStatusMessage(
          generatedBoth || langCount > 1
            ? 'Finished with LaTeX compilation errors on one or more documents.'
            : 'Pipeline completed with LaTeX compilation errors.',
        );
      }
    } else if (evt.event === 'error') {
      markActiveBatchFailed('Pipeline failed.', evt.data.message);
      setErrorBanner(evt.data.message);
      void loadHealth();
    }
  };

  /** Show that these documents wait for their turn. */
  const queueSlots = (slots: readonly WorkspaceSlotKey[]) =>
    setDocs((prev) => ({
      ...prev,
      ...Object.fromEntries(
        slots.map((slot) => [slot, { ...prev[slot], status: 'queued' as const }]),
      ),
    }));

  /** The documents as they are now, also for a retry of something that failed earlier. */
  const latestDocs = () => workspacesRef.current[activeCategoryRef.current].docs;

  const completeRun = () => {
    updateWorkspace(targetCategory(), (prev) => ({
      ...prev,
      run: prev.run && { ...prev.run, isComplete: true },
    }));
  };

  /** Write every document of a new run, or only what one that ended early still misses. */
  const writeRun = async (
    run: StudioRun,
    { isNew = false, execOverride }: { isNew?: boolean; execOverride?: ExecutionOverride } = {},
  ) => {
    const before = { ...workspacesRef.current[activeCategoryRef.current], run };
    const left = isNew ? run.slots : run.slots.filter((slot) => !before.docs[slot].compileResult);
    if (left.length === 0) {
      // Everything is written: it failed while the model was correcting a document.
      await handleFixBatchWithAi(run.slots, execOverride);
      return;
    }
    const controller = startOperation();
    setWorkspaceGeminiTier(execOverride?.geminiTier === 'free' ? 'free' : 'paid');
    const { activeProvider, activeTier } = beginExecTracking(execOverride, (nextOverride) => {
      void writeRun(run, { execOverride: nextOverride });
    });
    activeBatchRef.current = run.slots;
    updateWorkspace(targetCategory(), (prev) => ({
      ...prev,
      run,
      activeBatchSlots: run.slots,
      activeSlot: left[0],
      strategyResolution: isNew ? null : prev.strategyResolution,
      docs: isNew
        ? {
            ...prev.docs,
            ...Object.fromEntries(
              left.map((slot) => [
                slot,
                createEmptyDocSlot(targetOf(run.request, run.applicationId)),
              ]),
            ),
          }
        : prev.docs,
    }));
    queueSlots(left);
    setCompactPane('workspace');
    const verb = isNew ? 'Starting' : 'Continuing';
    setStatusMessage(
      activeTier === 'free' ? `${verb} with the Gemini Free Tier...` : `${verb}...`,
    );

    try {
      const toCompile = isNew ? [] : left.filter((slot) => hasLatex(before.docs[slot]));
      await compileSlots(toCompile, before.docs, controller.signal);
      if (toCompile.length < left.length) {
        await api.streamPipeline(
          {
            ...run.request,
            provider: activeProvider,
            gemini_tier: activeTier === 'free' ? 'free' : undefined,
            finished: isNew ? undefined : finishedWork(before),
          },
          handleStreamEvent,
          controller.signal,
        );
      } else {
        completeRun();
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('Pipeline failed.');
        setErrorBanner(errorMessage(err, 'Pipeline failed.'));
        void loadHealth();
      }
    } finally {
      finishOperation(true);
    }
  };

  const executeFullPipeline = async (
    sourceForm: StudioFormState,
    clarificationBlock = '',
    execOverride?: ExecutionOverride,
  ) => {
    if (getMissingRequiredFields(sourceForm).length > 0) {
      return;
    }
    const request = buildGenerateRequest(sourceForm, clarificationBlock);
    await writeRun(
      {
        key: runKey(buildGenerateRequest(sourceForm)),
        slots: resolveTargetSlotsForForm(sourceForm, request.document_mode),
        request,
        applicationId: applicationIdOf(sourceForm),
        isComplete: false,
      },
      { isNew: true, execOverride },
    );
  };

  /**
   * Read new attachments, check the required fields, ask the clarification
   * questions (if any), then run the pipeline.
   */
  async function handleRunFullPipeline(execOverride?: ExecutionOverride) {
    const prepared = await prepareJobContext(execOverride);
    if (!prepared) {
      return;
    }
    const missing = getMissingRequiredFields(prepared);
    if (missing.length > 0) {
      setErrorBanner(`Fill in the required fields: ${missing.join(', ')}.`);
      return;
    }
    if (prepared.workflowMode === 'application') {
      const previewReq = buildGenerateRequest(prepared);
      const check = await api.checkClarifications({
        document_type: previewReq.document_type,
        document_mode: previewReq.document_mode,
        strategy: previewReq.strategy,
        role: previewReq.role,
        company: previewReq.company,
        country: previewReq.country,
        job_description: previewReq.job_description,
        event_name: previewReq.event_name,
        professional_id: professionalId,
      });
      if (check.questions.length > 0) {
        setPendingClarification({ questions: check.questions, form: prepared });
        return;
      }
    }
    await executeFullPipeline(prepared, '', execOverride);
  }

  const currentDoc = docs[activeSlot];

  const streamStage2ForSlot = async (
    targetSlot: WorkspaceSlotKey,
    signal: AbortSignal,
    options?: {
      switchToLatexOnOutput?: boolean;
      execOverride?: ExecutionOverride;
    },
  ): Promise<{ compiledOk: boolean; hadError: boolean }> => {
    const slotDoc = docs[targetSlot];
    const slotResolution = slotDoc.strategyResolution ?? strategyResolution;
    const slotLabel = getSlotDisplayLabel(targetSlot);
    const switchToLatex = options?.switchToLatexOnOutput ?? true;
    const activeProvider = options?.execOverride?.provider ?? provider;
    const isFreeTier =
      activeProvider === 'gemini' && options?.execOverride?.geminiTier === 'free';
    let hadError = false;
    let compiledOk = true;

    updateDoc(targetSlot, (prev) => ({ ...prev, status: 'running' }));
    clearProgress();
    setStatusMessage(
      isFreeTier
        ? `Writing ${slotLabel} with the Gemini Free Tier...`
        : `Writing ${slotLabel}...`,
    );

    await api.streamGenerateLatex(
      {
        professional_id: professionalId,
        blueprint: slotDoc.blueprint,
        ...detailsOf(targetSlot, slotDoc),
        cultural_standard: slotResolution?.cultural_standard ?? null,
        compile_pdf: true,
        provider: activeProvider,
        ...(isFreeTier ? { gemini_tier: 'free' as const } : {}),
      },
      (evt) => {
        if (evt.event === 'status') {
          showRunStatus(evt.data);
        } else if (evt.event === 'latex') {
          updateDoc(targetSlot, (prev) => ({
            ...prev,
            latexCode: evt.data.latex_code,
            saveResult: null,
          }));
          if (switchToLatex) {
            focusTab('latex');
          }
        } else if (evt.event === 'compiled') {
          compiledOk = evt.data.success;
          applyCompileOutcome(targetSlot, evt.data);
          updateDoc(targetSlot, (prev) => ({
            ...prev,
            status: evt.data.success ? 'ready' : 'error',
          }));
          if (switchToLatex) {
            focusTab('latex');
          }
        } else if (evt.event === 'done') {
          compiledOk = evt.data.success;
          setStatusMessage(
            evt.data.success
              ? `${slotLabel} LaTeX compiled.`
              : `${slotLabel} compiled with LaTeX errors.`,
          );
        } else if (evt.event === 'error') {
          hadError = true;
          compiledOk = false;
          updateDoc(targetSlot, (prev) => ({ ...prev, status: 'error' }));
          setStatusMessage('LaTeX generation failed.');
          setErrorBanner(evt.data.message);
          void loadHealth();
        }
      },
      signal,
    );

    return { compiledOk, hadError };
  };

  const handleGenerateLatexFromBlueprint = async (
    execOverride?: ExecutionOverride,
  ) => {
    if (!currentDoc.blueprint.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const effectiveExec = resolveFollowUpExec(execOverride);
    const controller = startOperation();
    beginExecTracking(effectiveExec, (nextOverride) => {
      void handleGenerateLatexFromBlueprint(nextOverride);
    });
    try {
      const { hadError } = await streamStage2ForSlot(
        targetSlot,
        controller.signal,
        { execOverride: effectiveExec },
      );
      if (!hadError) {
        setActiveTab('latex');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        updateDoc(targetSlot, (prev) => ({ ...prev, status: 'error' }));
        setStatusMessage('LaTeX generation failed.');
        setErrorBanner(
          errorMessage(err, 'LaTeX generation failed.'),
        );
        void loadHealth();
      }
    } finally {
      finishOperation(false);
    }
  };

  const handleGenerateAllLatexFromBlueprints = async (
    targetSlots: WorkspaceSlotKey[],
    execOverride?: ExecutionOverride,
  ) => {
    const validSlots = targetSlots.filter(
      (key) => docs[key].blueprint.trim().length > 0,
    );
    if (validSlots.length === 0) {
      return;
    }
    const effectiveExec = resolveFollowUpExec(execOverride);
    const controller = startOperation();
    beginExecTracking(effectiveExec, (nextOverride) => {
      void handleGenerateAllLatexFromBlueprints(validSlots, nextOverride);
    });
    setActiveBatchSlots(validSlots);
    activeBatchRef.current = validSlots;
    setActiveSlot(validSlots[0]);
    queueSlots(validSlots);

    try {
      let allCompiledOk = true;
      let anyError = false;
      for (const slot of validSlots) {
        if (controller.signal.aborted) {
          return;
        }
        focusSlot(slot);
        const { compiledOk, hadError } = await streamStage2ForSlot(
          slot,
          controller.signal,
          { switchToLatexOnOutput: false, execOverride: effectiveExec },
        );
        allCompiledOk = allCompiledOk && compiledOk;
        if (hadError) {
          anyError = true;
          markActiveBatchFailed('LaTeX generation failed.');
          break;
        }
      }
      if (!anyError) {
        if (!userPinnedSlotRef.current) {
          setActiveSlot(validSlots[0]);
          setActiveTab('latex');
        }
        const labels = validSlots.map(getSlotDisplayLabel).join(', ');
        setStatusMessage(
          allCompiledOk
            ? `Compiled ${labels} PDFs from blueprints.`
            : 'Finished with LaTeX compilation errors on one or more documents.',
        );
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('LaTeX generation failed.');
        setErrorBanner(
          errorMessage(err, 'LaTeX generation failed.'),
        );
        void loadHealth();
      }
    } finally {
      finishOperation(true);
    }
  };

  /**
   * Make PDFs from the LaTeX of `source`, one after the other, without a model. Returns
   * whether every document compiled.
   */
  const compileSlots = async (
    slots: readonly WorkspaceSlotKey[],
    source: Record<WorkspaceSlotKey, DocumentSlotState>,
    signal: AbortSignal,
  ): Promise<boolean> => {
    let isEveryPdfMade = true;
    for (const slot of slots) {
      signal.throwIfAborted();
      focusSlot(slot);
      updateDoc(slot, (prev) =>
        prev.status === 'queued' ? { ...prev, status: 'running' } : prev,
      );
      const label = getSlotDisplayLabel(slot);
      setStatusMessage(`Creating the PDF of ${label}...`);
      const res = await api.compileLatex(
        {
          latex_code: source[slot].latexCode,
          ...detailsOf(slot, source[slot]),
        },
        signal,
      );
      applyCompileOutcome(slot, res);
      updateDoc(slot, (prev) => ({ ...prev, status: res.success ? 'ready' : 'error' }));
      setStatusMessage(
        res.success
          ? `${label} compiled (${res.page_count === null ? '? pages' : countOf(res.page_count, 'page')}).`
          : `Compilation reported ${countOf(res.diagnostics.length, 'error')}.`,
      );
      isEveryPdfMade &&= res.success;
    }
    return isEveryPdfMade;
  };

  const handleCompileAll = async (targetSlots: WorkspaceSlotKey[]) => {
    const controller = startOperation();
    setActiveBatchSlots(targetSlots);
    activeBatchRef.current = targetSlots;
    queueSlots(targetSlots);
    try {
      const isEveryPdfMade = await compileSlots(targetSlots, docs, controller.signal);
      if (!userPinnedSlotRef.current) {
        setActiveSlot(targetSlots[0]);
      }
      setStatusMessage(
        isEveryPdfMade
          ? `Compiled ${listOf(targetSlots.map(getSlotDisplayLabel))}.`
          : 'Finished with LaTeX compilation errors on one or more documents.',
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('Compilation failed.');
        setErrorBanner(errorMessage(err, 'Compilation failed.'));
        void loadHealth();
      }
    } finally {
      finishOperation(true);
    }
  };

  const handleCompile = async () => {
    if (isBusy || !hasLatex(currentDoc)) {
      return;
    }
    const controller = startOperation();
    try {
      await compileSlots([activeSlot], docs, controller.signal);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStatusMessage('Compilation failed.');
        setErrorBanner(
          errorMessage(err, 'Compilation failed.'),
        );
        void loadHealth();
      }
    } finally {
      finishOperation(false);
    }
  };

  const repairSingleSlot = async (
    targetSlot: WorkspaceSlotKey,
    signal: AbortSignal,
    overrideFeedback?: string,
    execOverride?: ExecutionOverride,
  ): Promise<CompileResponse | null> => {
    const slotDoc = latestDocs()[targetSlot];
    const feedback =
      overrideFeedback?.trim() ||
      slotDoc.fixFeedback.trim() ||
      (slotDoc.compileResult
        ? buildDefaultFixFeedback(slotDoc.compileResult)
        : '');
    if (!slotDoc.latexCode.trim() || !feedback) {
      return null;
    }

    const activeProvider = execOverride?.provider ?? provider;
    const isFreeTier =
      activeProvider === 'gemini' && execOverride?.geminiTier === 'free';
    updateDoc(targetSlot, (prev) => ({ ...prev, status: 'running' }));
    const slotResolution = slotDoc.strategyResolution ?? strategyResolution;
    const res = await api.fixLatex(
      {
        latex_code: slotDoc.latexCode,
        error_feedback: feedback,
        ...detailsOf(targetSlot, slotDoc),
        cultural_standard: slotResolution?.cultural_standard ?? null,
        page_count: slotDoc.compileResult?.page_count ?? null,
        compile_pdf: true,
        provider: activeProvider,
        ...(isFreeTier ? { gemini_tier: 'free' as const } : {}),
      },
      signal,
    );
    updateDoc(targetSlot, (prev) => ({
      ...prev,
      latexCode: res.latex_code,
      status: res.compile_result?.success ? 'ready' : 'error',
    }));
    applyCompileOutcome(targetSlot, res.compile_result);
    if (res.compile_result?.success && !res.compile_result.page_overflow) {
      updateDoc(targetSlot, (prev) => ({ ...prev, fixFeedback: '' }));
    }
    return res.compile_result;
  };

  const handleFixWithAi = async (execOverride?: ExecutionOverride) => {
    if (!currentDoc.latexCode.trim() || !currentDoc.fixFeedback.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const effectiveExec = resolveFollowUpExec(execOverride);
    const controller = startOperation();
    const { activeTier } = beginExecTracking(effectiveExec, (nextOverride) => {
      void handleFixWithAi(nextOverride);
    });
    setStatusMessage(
      activeTier === 'free'
        ? `Correcting ${getSlotDisplayLabel(targetSlot)} with the Gemini Free Tier...`
        : `Correcting ${getSlotDisplayLabel(targetSlot)} with the AI model...`,
    );
    try {
      const compileResult = await repairSingleSlot(
        targetSlot,
        controller.signal,
        undefined,
        effectiveExec,
      );
      setStatusMessage(
        compileResult?.success
          ? `${getSlotDisplayLabel(targetSlot)} repaired and recompiled.`
          : 'Repair finished, but compilation still reported errors.',
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        updateDoc(targetSlot, (prev) => ({ ...prev, status: 'error' }));
        setStatusMessage('AI repair failed.');
        setErrorBanner(
          errorMessage(err, 'AI repair failed.'),
        );
        void loadHealth();
      }
    } finally {
      finishOperation(true);
    }
  };

  const handleFixBatchWithAi = async (
    targetSlots: WorkspaceSlotKey[],
    execOverride?: ExecutionOverride,
  ) => {
    const repairableSlots = targetSlots.filter((key) => {
      const slot = latestDocs()[key];
      const feedback =
        slot.fixFeedback.trim() ||
        (slot.compileResult ? buildDefaultFixFeedback(slot.compileResult) : '');
      return slot.latexCode.trim().length > 0 && feedback.length > 0;
    });
    if (repairableSlots.length === 0) {
      return;
    }

    const effectiveExec = resolveFollowUpExec(execOverride);
    const controller = startOperation();
    const { activeTier } = beginExecTracking(effectiveExec, (nextOverride) => {
      void handleFixBatchWithAi(repairableSlots, nextOverride);
    });
    if (relevantBatchKeys.length === 0) {
      setActiveBatchSlots(repairableSlots);
      activeBatchRef.current = repairableSlots;
    }
    queueSlots(repairableSlots);

    try {
      let remainingIssues = 0;
      let firstIssueSlot: WorkspaceSlotKey | null = null;
      for (let idx = 0; idx < repairableSlots.length; idx += 1) {
        if (controller.signal.aborted) {
          return;
        }
        const slot = repairableSlots[idx];
        focusSlot(slot);
        setStatusMessage(
          activeTier === 'free'
            ? `Correcting ${getSlotDisplayLabel(slot)} with the Gemini Free Tier (${idx + 1} of ${repairableSlots.length})...`
            : `Correcting ${getSlotDisplayLabel(slot)} with the AI model (${idx + 1} of ${repairableSlots.length})...`,
        );
        const compileResult = await repairSingleSlot(
          slot,
          controller.signal,
          undefined,
          effectiveExec,
        );
        const stillBroken =
          !compileResult ||
          !compileResult.success ||
          Boolean(compileResult.page_overflow);
        if (stillBroken) {
          remainingIssues += 1;
          firstIssueSlot ??= slot;
        }
      }

      if (!userPinnedSlotRef.current) {
        setActiveSlot(firstIssueSlot ?? repairableSlots[0]);
      }
      const labels = repairableSlots.map(getSlotDisplayLabel).join(', ');
      setStatusMessage(
        remainingIssues === 0
          ? `Repaired and recompiled ${labels}.`
          : `Batch repair finished; ${countOf(remainingIssues, 'document')} still ${remainingIssues === 1 ? 'needs' : 'need'} attention.`,
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('Batch AI repair failed.');
        setErrorBanner(
          errorMessage(err, 'Batch AI repair failed.'),
        );
        void loadHealth();
      }
    } finally {
      finishOperation(true);
    }
  };

  const persistSingleSlot = async (
    targetSlot: WorkspaceSlotKey,
    signal: AbortSignal,
    triggerPortfolioDeploy = true,
    written = docs,
  ): Promise<SaveDocumentResponse | null> => {
    const slot = written[targetSlot];
    const artifactId = slot.compileResult?.artifact_id;
    if (!artifactId || !slot.latexCode.trim()) {
      return null;
    }
    const res = await api.saveDocument(
      {
        professional_id: professionalId,
        ...detailsOf(targetSlot),
        ...applicationContext(targetSlot, slot, activeWs, form),
        blueprint: slot.blueprint,
        latex_code: slot.latexCode,
        artifact_id: artifactId,
        entry_ids: slot.entryIds,
        upload_to_cloudinary: true,
        trigger_portfolio_deploy: triggerPortfolioDeploy,
      },
      signal,
    );
    updateDoc(targetSlot, (prev) => ({
      ...prev,
      saveResult: res,
      savedArtifactId: artifactId,
      savedBlueprint: slot.blueprint,
    }));
    const { application } = res;
    if (application) {
      setDocs((prev) => withApplication(prev, targetSlot, application.id));
    }
    if (isBaselineSlot(targetSlot)) {
      // The choice was for this resume: the next one starts from its own default.
      setForm((prev) => ({ ...prev, keepEntries: undefined }));
    }
    return res;
  };

  /**
   * Gives new applications their English texts right away. Only with Gemini, which read all of
   * them to write the documents; a local model would keep the computer busy without asking.
   */
  const translateNewApplications = (saved: Iterable<SaveDocumentResponse | null>) => {
    const ids = new Set(
      [...saved].flatMap((res) => (res?.application?.is_new ? [res.application.id] : [])),
    );
    if (provider === 'gemini') {
      ids.forEach((id) => void english.write(id, { provider, geminiTier: activeGeminiTier }));
    }
  };

  const handleSaveActive = async () => {
    if (!currentDoc.compileResult?.artifact_id || !currentDoc.latexCode.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const controller = startOperation();
    setStatusMessage(
      `Publishing ${getSlotDisplayLabel(targetSlot)}...`,
    );
    try {
      translateNewApplications([await persistSingleSlot(targetSlot, controller.signal, true)]);
      // The saved notice says what was saved and where.
      setStatusMessage(null);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStatusMessage('Save failed.');
        setErrorBanner(errorMessage(err, 'Save failed.'));
        void loadHealth();
      }
    } finally {
      finishOperation(false);
    }
  };

  const handleSaveBatch = async (targetSlots: WorkspaceSlotKey[]) => {
    const readySlots = targetSlots.filter(
      (key) => docs[key].compileResult?.artifact_id && docs[key].latexCode.trim(),
    );
    if (readySlots.length === 0) {
      return;
    }
    const pendingSlots = readySlots.filter((key) => {
      const slot = docs[key];
      return !(
        slot.saveResult &&
        slot.savedArtifactId !== null &&
        slot.savedArtifactId === slot.compileResult?.artifact_id
      );
    });
    const controller = startOperation();
    const labelList = readySlots.map(getSlotDisplayLabel);
    setStatusMessage(`Publishing ${listOf(labelList)}...`);
    try {
      const savedMap = new Map<WorkspaceSlotKey, SaveDocumentResponse>();
      const savedNow: (SaveDocumentResponse | null)[] = [];
      for (const slotKey of readySlots) {
        const existing = docs[slotKey].saveResult;
        if (
          existing &&
          docs[slotKey].savedArtifactId === docs[slotKey].compileResult?.artifact_id
        ) {
          savedMap.set(slotKey, existing);
        }
      }
      let written = docs;
      for (let idx = 0; idx < pendingSlots.length; idx += 1) {
        const slotKey = pendingSlots[idx];
        const isLast = idx === pendingSlots.length - 1;
        const res = await persistSingleSlot(slotKey, controller.signal, isLast, written);
        savedNow.push(res);
        if (res?.application) {
          written = withApplication(written, slotKey, res.application.id);
        }
        if (res) {
          savedMap.set(slotKey, res);
        }
      }
      translateNewApplications(savedNow);
      const summaryItems = readySlots.flatMap((slotKey): BatchSaveSummary['items'] => {
        const res = savedMap.get(slotKey);
        return res
          ? [
              {
                slotKey,
                label: getSlotDisplayLabel(slotKey),
                uploadedToCloudinary: res.uploaded_to_cloudinary,
                application: res.application,
                applicationProblem: res.application_problem,
              },
            ]
          : [];
      });
      const deployTriggered = Array.from(savedMap.values()).some(
        (res) => res.portfolio_deploy_triggered,
      );
      if (summaryItems.length > 1) {
        // The saved notice says what was saved and where.
        const deployProblem = [...savedMap.values()].find(
          (res) => res.portfolio_deploy_problem,
        )?.portfolio_deploy_problem;
        setBatchSaveSummary({ items: summaryItems, deployTriggered, deployProblem });
        setStatusMessage(null);
      } else if (summaryItems.length === 1) {
        setStatusMessage(`Saved ${summaryItems[0].label}.`);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStatusMessage('Save failed.');
        setErrorBanner(errorMessage(err, 'Save failed.'));
        void loadHealth();
      }
    } finally {
      finishOperation(false);
    }
  };

  const handleSaveLocalPdfs = async (slotKeys: WorkspaceSlotKey[]) => {
    const items = slotKeys
      .map((slotKey) => {
        const comp = docs[slotKey]?.compileResult;
        if (!comp?.artifact_id) {
          return null;
        }
        const label = getSlotDisplayLabel(slotKey);
        return {
          artifactId: comp.artifact_id,
          filename: extractPdfFilename(comp.pdf_path, label),
          label,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (items.length === 0) {
      return;
    }

    setErrorBanner(null);
    setLocalExportSummary(null);
    setStatusMessage(
      items.length > 1
        ? `Choose a local folder for ${items.length} PDFs...`
        : `Choose a local folder for ${items[0].label} PDF...`,
    );
    try {
      const result = await exportArtifactsLocally({
        items,
        api,
        title:
          items.length > 1
            ? `Select folder to save ${items.length} PDFs`
            : `Select folder to save ${items[0].label} PDF`,
      });
      if (!result) {
        setStatusMessage('Local PDF export canceled.');
        return;
      }
      setLocalExportSummary(result);
      setStatusMessage(
        result.count > 1
          ? `Saved ${result.count} PDFs to ${result.destinationDir}.`
          : `Saved ${result.savedFiles[0] ?? 'PDF'} to ${result.destinationDir}.`,
      );
    } catch (err) {
      setStatusMessage('Local PDF export failed.');
      setErrorBanner(
        errorMessage(err, 'Unable to save PDF locally.'),
      );
    }
  };

  const researchedCompany = currentDoc.target?.company ?? '';
  const pdfPreviewUrl = currentDoc.compileResult?.artifact_id
    ? api.getArtifactPdfUrl(currentDoc.compileResult.artifact_id)
    : null;
  const isSinglePageStrategy =
    activeDocType === 'cover_letter' || activeDetails.strategy !== 'master_cv';

  // What the last run still misses, while the form asks for the same documents.
  const leftSlots = documentsLeft(activeWs);
  const canContinue =
    leftSlots.length > 0 &&
    !hasUnreadAttachments &&
    activeWs.run?.key === requestKeyOf(form.workflowMode);

  const recompileHint =
    restored.count === 1
      ? 'Recompile the document to preview or publish its PDF.'
      : restored.count > 1
        ? 'Recompile the documents to preview or publish their PDFs.'
        : undefined;
  const studioHint = canContinue
    ? 'Select Continue in Document Studio to finish what was being written.'
    : recompileHint;

  const isSlotCompleted = (slotKey: WorkspaceSlotKey): boolean => {
    const slot = docs[slotKey];
    return slot.status === 'ready' || slot.status === 'error';
  };

  const categorySlots: WorkspaceSlotKey[] =
    form.workflowMode === 'baseline'
      ? ALL_BASELINE_LANGUAGES.map(baselineSlotKey)
      : ['resume', 'cover_letter'];

  const completedCategorySlots = categorySlots.filter(isSlotCompleted);

  const readyBatchSlots: WorkspaceSlotKey[] = completedCategorySlots.filter(
    (key) => Boolean(docs[key].compileResult?.artifact_id),
  );

  // Restored or stopped documents: their text is there, their PDF is not.
  const uncompiledSlots: WorkspaceSlotKey[] = categorySlots.filter(
    (key) => hasLatex(docs[key]) && docs[key].compileResult === null,
  );

  const needsFixBatchSlots: WorkspaceSlotKey[] = categorySlots.filter((key) => {
    const slot = docs[key];
    const comp = slot.compileResult;
    return (
      slot.latexCode.trim().length > 0 &&
      Boolean(comp) &&
      (!comp?.success || Boolean(comp.page_overflow))
    );
  });

  const batchFixLabel =
    form.workflowMode === 'baseline'
      ? `Fix All with AI (${needsFixBatchSlots.length})`
      : 'Fix Both with AI';

  const readyBlueprintSlots: WorkspaceSlotKey[] = categorySlots.filter(
    (key) => docs[key].blueprint.trim().length > 0,
  );

  const relevantBatchKeys: WorkspaceSlotKey[] =
    activeBatchSlots.length > 0 &&
    (form.workflowMode === 'baseline'
      ? activeBatchSlots.every(isBaselineSlot)
      : activeBatchSlots.every((key) => !isBaselineSlot(key)))
      ? activeBatchSlots
      : [];

  // Never leak another slot's StrategyResolution (e.g., FR showing under PT-BR)
  // during multi-slot batches while the active slot is still drafting.
  const activeSlotResolution: StrategyResolution | null =
    relevantBatchKeys.length > 1
      ? currentDoc.strategyResolution
      : currentDoc.strategyResolution ?? strategyResolution;

  const hasBlueprintOutput = currentDoc.blueprint.trim().length > 0;
  const hasLatexOutput = currentDoc.latexCode.trim().length > 0;
  const hasAnyCategoryOutput = workspaceHasOutput(activeWs);
  const anySlotHasLatex = Object.values(docs).some(
    (slot) => slot.latexCode.trim().length > 0,
  );
  const categoryEmptyCopy = getCategoryEmptyCopy(activeCategory);
  const showWorkspaceToolbar =
    isBusy || hasAnyCategoryOutput || Boolean(statusMessage) || isProcessingAttachments;
  const isInspectingCompletedDuringRun = isBusy && isSlotCompleted(activeSlot);
  const activeRunningSlot: WorkspaceSlotKey | null =
    relevantBatchKeys.find((key) => docs[key].status === 'running') ??
    runningSlotRef.current;

  // Another document keeps the open stage, unless it has no LaTeX yet. During a
  // run, a finished document opens at its result, since the live one is still
  // at its blueprint.
  const handleSelectDocument = (rawKey: string) => {
    const slotKey = rawKey as WorkspaceSlotKey;
    if (!docs[slotKey] || !(isSlotCompleted(slotKey) || (!isBusy && hasText(docs[slotKey])))) {
      return;
    }
    if (isBusy) {
      userPinnedSlotRef.current = true;
    }
    setActiveSlot(slotKey);
    const hasLatex = docs[slotKey].latexCode.trim().length > 0;
    if (isBusy || !hasLatex) {
      setActiveTab(hasLatex ? 'latex' : 'blueprint');
    }
  };

  const handleFollowLive = () => {
    userPinnedSlotRef.current = false;
    const liveSlot = activeRunningSlot;
    if (liveSlot && docs[liveSlot]) {
      setActiveSlot(liveSlot);
      setActiveTab(
        docs[liveSlot].latexCode.trim().length > 0 ? 'latex' : 'blueprint',
      );
    }
  };

  // During a run, its documents, each with how far it is; afterwards, every
  // finished document of the category.
  const documentKeys: WorkspaceSlotKey[] = isBusy
    ? relevantBatchKeys
    : categorySlots.filter((key) => isSlotCompleted(key) || hasText(docs[key]));
  const documentTabs: DocumentTab[] =
    documentKeys.length > 1
      ? documentKeys.map((key) => ({
          key,
          label: getSlotDisplayLabel(key),
          status: docs[key].status,
          isPlanned: !isBusy && !hasLatex(docs[key]) && hasText(docs[key]),
          pageCount: docs[key].compileResult?.page_count ?? null,
          pageOverflow: Boolean(docs[key].compileResult?.page_overflow),
          compileFailed: docs[key].compileResult?.success === false,
        }))
      : [];

  return (
    <FileDropLayer
      activeTarget={
        activeView === 'studio' || activeView === 'intake' ? activeView : null
      }
    >
      <CloseGuard />
      <div className="relative flex h-screen min-w-0 flex-col overflow-hidden bg-surface-base text-text-primary">
        <StudioHeader
          health={health}
          healthError={healthError}
          checkingHealth={checkingHealth}
          provider={provider}
          onProviderChange={handleStudioProviderChange}
          providerDisabled={isBusy || isProcessingAttachments}
          showProviderSwitcher={AI_ENABLED_VIEWS.has(activeView)}
          onRefreshHealth={() => void loadHealth()}
          activeView={activeView}
          onViewChange={openView}
          onOpenShortcuts={openShortcuts}
        />

        {/* In a short window, several notices leave room for the view. */}
        <div className="relative max-h-[45vh] shrink-0 overflow-y-auto">
          {studioBack.length > 0 && (activeView === 'home' || activeView === 'studio') && (
            <RestoredWorkNotice
              parts={studioBack}
              place="Document Studio"
              hint={studioHint}
              goesOn={studioGoesOn}
              staying="What you have published stays in Saved Documents."
              onOpen={activeView === 'home' ? handleOpenRestored : undefined}
              onDiscard={discardStudio}
              onDismiss={() => setIsStudioBack(false)}
            />
          )}
          {intakeBack.length > 0 && (activeView === 'home' || activeView === 'intake') && (
            <RestoredWorkNotice
              parts={intakeBack}
              place="Career Intake"
              staying="What you have saved stays in your Career Database."
              onOpen={activeView === 'home' ? () => setActiveView('intake') : undefined}
              onDiscard={discardIntake}
              onDismiss={() => setIntakeBack([])}
            />
          )}
          {activeView === 'home' && (
            <UnsavedFormsNotices
              dismissed={dismissedForms}
              onDismiss={(place) => setDismissedForms((prev) => [...prev, place])}
              onOpen={({ place, section }) =>
                place === 'Career Database'
                  ? handleOpenDatabase(section)
                  : openView(place === 'Applications' ? 'applications' : 'digest')
              }
            />
          )}
        </div>

        {activeView === 'home' && (
          <MainMenuHome
            profile={profileSummary}
            counts={profileCounts}
            overview={overview}
            studioBusy={isBusy || isProcessingAttachments}
            onOpenStudio={() => openView('studio')}
            onOpenDatabase={handleOpenDatabase}
            onOpenIntake={() => setActiveView('intake')}
            onOpenApplications={() => openView('applications')}
            onOpenDigest={() => openView('digest')}
          />
        )}

        {activeView === 'applications' && (
          <ApplicationsView
            api={api}
            initialId={openApplicationId}
            isStudioBusy={isBusy || isProcessingAttachments}
            onWriteDocument={handleWriteForApplication}
            onOpenStudio={() => openView('studio')}
            onCountChange={handleApplicationCount}
            englishRuns={english.runs}
            englishResult={english.stored}
            onPutInEnglish={(id) =>
              void english.write(id, { provider, geminiTier: activeGeminiTier })
            }
            onRenewForm={(application) =>
              void english.renew(application, { provider, geminiTier: activeGeminiTier })
            }
            onStopRenewal={english.stopRenewal}
            matchRuns={matches.runs}
            matchResult={matches.stored}
            onCheckMatch={(application) =>
              void matches.check(application, { provider, geminiTier: activeGeminiTier })
            }
            onStopMatch={matches.stop}
          />
        )}

        {activeView === 'digest' && (
          <DigestView
            api={api}
            jobDigest={jobDigest}
            isStudioBusy={isBusy || isProcessingAttachments}
            onWriteResume={(application) => handleWriteForApplication(application, 'resume')}
            onOpenApplication={handleOpenApplication}
            onApplicationAdded={handleApplicationAdded}
          />
        )}

        {activeView === 'database' && (
          <CareerDatabaseView
            api={api}
            section={databaseSection}
            onSectionChange={setDatabaseSection}
            documentsCollection={documentsCollection}
            githubDeployConfigured={Boolean(health?.github_deploy_configured)}
            provider={provider}
            geminiTier={activeGeminiTier}
            onOpenStudio={() => openView('studio')}
            onRequestBaselineRebuild={handleRequestBaselineRebuild}
            onProfileSynced={handleProfileSynced}
          />
        )}

        {/*
          Career Intake stays mounted (hidden) like the Studio, so drafted notes,
          queued attachments, in-flight drafts and reviews survive switching to
          the Studio, Career Database or Main Menu and back.
        */}
        <div
          data-testid="intake-view-container"
          hidden={activeView !== 'intake'}
          className={
            activeView === 'intake'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'hidden'
          }
        >
          <MultimodalIntakeView
            key={intakeNumber}
            api={api}
            profile={profileSummary}
            provider={provider}
            health={health}
            onProviderChange={handleStudioProviderChange}
            onProfileSynced={handleProfileSynced}
            onRequestBaselineRebuild={handleRequestBaselineRebuild}
            onOpenDatabase={handleOpenDatabase}
            onRestored={setIntakeBack}
          />
        </div>

        <main
          aria-label="Document Studio"
          hidden={activeView !== 'studio'}
          className={
            activeView === 'studio'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'hidden'
          }
        >
        <div
          role="tablist"
          aria-label="Compact window pane switcher"
          onKeyDown={handleTabListKeys}
          className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-border-subtle bg-surface-panel p-2 lg:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={compactPane === 'config'}
            tabIndex={compactPane === 'config' ? 0 : -1}
            onClick={() => setCompactPane('config')}
            className={`inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              compactPane === 'config'
                ? 'bg-accent text-white shadow-sm'
                : 'bg-surface-elevated text-text-secondary hover:text-text-primary'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Configure
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={compactPane === 'workspace'}
            tabIndex={compactPane === 'workspace' ? 0 : -1}
            onClick={() => setCompactPane('workspace')}
            className={`inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              compactPane === 'workspace'
                ? 'bg-accent text-white shadow-sm'
                : 'bg-surface-elevated text-text-secondary hover:text-text-primary'
            }`}
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            Workspace
            {currentDoc.compileResult?.artifact_id && !isBusy && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  compactPane === 'workspace' ? 'bg-white' : 'bg-emerald-500'
                }`}
              />
            )}
          </button>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
          <JobConfigSidebar
            form={form}
            isBusy={isBusy}
            isProcessingAttachments={isProcessingAttachments}
            className={compactPane === 'config' ? 'flex flex-1 lg:flex-none' : 'hidden lg:flex'}
            onChange={handleFormChange}
            earlierResume={earlierResume}
            startingResumes={startingResumes}
            attachments={jdAttachments}
            links={jdLinks}
            onImportError={setErrorBanner}
            clearedBy={clearedBy}
            onClear={clearInputs}
            onUndoClear={undoClear}
            documentsLeft={canContinue ? leftSlots.length : 0}
            onContinue={() => activeWs.run && void writeRun(activeWs.run)}
            onRunFullPipeline={() => void handleRunFullPipeline()}
          />

          <section
            aria-label="Workspace"
            className={`relative min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto ${
              compactPane === 'workspace' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {showWorkspaceToolbar && (
              <WorkspaceToolbar
                isBusy={isBusy}
                isProcessingAttachments={isProcessingAttachments}
                isInspectingCompletedDuringRun={isInspectingCompletedDuringRun}
                workflowMode={form.workflowMode}
                activeSlot={activeSlot}
                activeRunningSlot={activeRunningSlot}
                activeTab={activeTab}
                splitMode={splitMode}
                statusMessage={statusMessage}
                progress={progress}
                isProgressShownBelow={
                  activeTab === 'blueprint' ? !hasBlueprintOutput : !hasLatexOutput
                }
                currentDoc={currentDoc}
                documents={documentTabs}
                uncompiledSlots={uncompiledSlots}
                readyBatchSlots={readyBatchSlots}
                needsFixBatchSlots={needsFixBatchSlots}
                batchFixLabel={batchFixLabel}
                hasAnyCategoryOutput={hasAnyCategoryOutput}
                hasLatexOutput={hasLatexOutput}
                anySlotHasLatex={anySlotHasLatex}
                onSelectDocument={handleSelectDocument}
                onSelectTab={setActiveTab}
                onChangeSplitMode={setSplitMode}
                onFollowLive={handleFollowLive}
                onCancel={handleCancel}
                onCompile={() => void handleCompile()}
                onCompileAll={(slots) => void handleCompileAll(slots)}
                onFixBatchWithAi={(slots) => void handleFixBatchWithAi(slots)}
                onExportLocalPdfs={(slots) => void handleSaveLocalPdfs(slots)}
                onSaveBatch={(slots) => void handleSaveBatch(slots)}
                onSaveActive={() => void handleSaveActive()}
              />
            )}

            {(isBusy || hasAnyCategoryOutput) && activeSlotResolution && (
              <StrategyBanner
                resolution={activeSlotResolution}
                documentType={activeDocType}
                onLookUpAgain={
                  researchedCompany
                    ? () => api.lookUpCompanyAgain(researchedCompany)
                    : undefined
                }
              />
            )}

            {errorBanner && (
              <ErrorAlertBanner
                message={errorBanner}
                provider={provider}
                geminiConfigured={health?.gemini_configured !== false}
                geminiFreeConfigured={health?.gemini_free_configured === true}
                geminiFreeModel={health?.gemini_free_model ?? null}
                failedGeminiTier={errorGeminiTier}
                canRetryAction={hasRetryAction}
                providerDisabled={isBusy || isProcessingAttachments}
                onRetryWithFreeTier={() => {
                  const retry = failedRetryMapRef.current[activeCategory];
                  if (!retry || isBusy || isProcessingAttachments) {
                    return;
                  }
                  setWorkspaceGeminiTier('free');
                  setErrorBanner(null);
                  retry({ provider: 'gemini', geminiTier: 'free' });
                }}
                onRetryInLocalMode={() => {
                  const retry = failedRetryMapRef.current[activeCategory];
                  handleStudioProviderChange('ollama');
                  setErrorBanner(null);
                  if (retry && !isBusy && !isProcessingAttachments) {
                    retry({ provider: 'ollama' });
                  }
                }}
                onSwitchProvider={handleStudioProviderChange}
                onDismiss={() => setErrorBanner(null)}
              />
            )}

            <WorkspaceBanners
              activeSlot={activeSlot}
              batchSaveSummary={batchSaveSummary}
              singleSaveResult={currentDoc.saveResult}
              localExportSummary={localExportSummary}
              onDismissLocalExport={() => setLocalExportSummary(null)}
              onOpenSavedDocuments={handleOpenSavedDocuments}
              onOpenApplication={handleOpenApplication}
            />

            <WorkspaceContent
              activeTab={activeTab}
              activeSlot={activeSlot}
              activeDocType={activeDocType}
              activeSlotLanguage={activeSlotLanguage}
              workflowMode={form.workflowMode}
              splitMode={splitMode}
              isDark={isDark}
              isBusy={isBusy}
              isSinglePageStrategy={isSinglePageStrategy}
              hasBlueprintOutput={hasBlueprintOutput}
              hasLatexOutput={hasLatexOutput}
              statusMessage={statusMessage}
              progress={progress}
              categoryEmptyCopy={categoryEmptyCopy}
              currentDoc={currentDoc}
              pdfPreviewUrl={pdfPreviewUrl}
              readyBlueprintSlots={readyBlueprintSlots}
              needsFixBatchSlots={needsFixBatchSlots}
              batchFixLabel={batchFixLabel}
              onChangeBlueprint={(nextValue) =>
                updateDoc(activeSlot, (prev) => ({ ...prev, blueprint: nextValue, entryIds: [] }))
              }
              onChangeLatex={(value) =>
                updateDoc(activeSlot, (prev) => ({ ...prev, latexCode: value }))
              }
              onChangeFixFeedback={(value) =>
                updateDoc(activeSlot, (prev) => ({ ...prev, fixFeedback: value }))
              }
              onJumpToLine={(line) =>
                updateDoc(activeSlot, (prev) => ({
                  ...prev,
                  focusRequest: {
                    line,
                    seq: (prev.focusRequest?.seq ?? 0) + 1,
                  },
                }))
              }
              onCompileShortcut={() => void handleCompile()}
              onGenerateLatexSingle={() => void handleGenerateLatexFromBlueprint()}
              onGenerateLatexAll={(slots) =>
                void handleGenerateAllLatexFromBlueprints(slots)
              }
              onRunFix={() => void handleFixWithAi()}
              onRunBatchFix={(slots) => void handleFixBatchWithAi(slots)}
            />
          </section>
        </div>
        </main>

        <div {...announcementRegion} />

        {shortcutsOpen && (
          <ShortcutsDialog
            singleKeys={singleKeys}
            onSingleKeysChange={changeSingleKeys}
            onClose={closeShortcuts}
          />
        )}

        {nextDocument && (
          <ConfirmDialog
            title="Replace the job details in Document Studio?"
            confirmLabel="Replace"
            onConfirm={() => fillStudio(nextDocument)}
            onCancel={() => setNextDocument(null)}
          >
            Document Studio describes another position that has no published document yet. Its
            details and attachments make room for this one.
          </ConfirmDialog>
        )}

        {pendingClarification && (
          <ClarificationDialog
            questions={pendingClarification.questions}
            actionLabel="Generate"
            onConfirm={(clarificationBlock) => {
              setPendingClarification(null);
              void executeFullPipeline(pendingClarification.form, clarificationBlock);
            }}
            onSkip={() => {
              setPendingClarification(null);
              void executeFullPipeline(pendingClarification.form);
            }}
            onCancel={() => setPendingClarification(null)}
          />
        )}
      </div>
    </FileDropLayer>
  );
}
