import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Columns2,
  Download,
  Eye,
  FileText,
  FolderDown,
  FolderOpen,
  Hammer,
  Loader2,
  Save,
  SlidersHorizontal,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StudioApiClient, studioApi } from './api/client';
import type {
  ClarificationQuestion,
  CompileResponse,
  DocumentMode,
  DocumentType,
  GenerateRequest,
  HealthResponse,
  LLMProvider,
  LanguageCode,
  RequestedStrategyType,
  SaveDocumentResponse,
  StrategyResolution,
  StrategyType,
  StreamEvent,
} from './api/types';
import { BlueprintViewer } from './components/BlueprintViewer';
import { ClarificationDialog } from './components/ClarificationDialog';
import { DiagnosticsDrawer } from './components/DiagnosticsDrawer';
import { ErrorAlertBanner } from './components/ErrorAlertBanner';
import { JobConfigSidebar } from './components/JobConfigSidebar';
import {
  type BatchSaveSummary,
  type CategoryWorkspace,
  type CompactPane,
  type DocumentSlotState,
  type SplitMode,
  type WorkspaceCategory,
  type WorkspaceSlotKey,
  type WorkspaceTab,
  baselineSlotKey,
  createEmptyDocSlot,
  createInitialWorkspaces,
  getCategoryEmptyCopy,
  getSlotDisplayLabel,
  getSlotDocumentType,
  getSlotLanguage,
  getWorkspaceCategory,
  isBaselineSlot,
  workspaceHasOutput,
} from './utils/workspaceState';
import { LatexEditor } from './components/LatexEditor';
import { PdfPreview } from './components/PdfPreview';
import {
  type ProcessItemSummary,
  StrategyBanner,
} from './components/StrategyBanner';
import { StudioHeader } from './components/StudioHeader';
import { useSystemTheme } from './hooks/useSystemTheme';
import { mergeClarificationsIntoJd } from './utils/clarification';
import { fileToDataUrl } from './utils/fileEncoding';
import {
  ALL_BASELINE_LANGUAGES,
  type StudioFormState,
  extractUrlsFromText,
  getMissingRequiredFields,
  isNetworkingMode,
} from './utils/formValidation';
import { buildDefaultFixFeedback } from './utils/latexDiagnostics';
import {
  type LocalExportResult,
  exportArtifactsLocally,
  extractPdfFilename,
  openLocalFolderViaTauri,
} from './utils/localExport';
import { openViaTauriIfAvailable } from './utils/pdfLinks';

interface AppProps {
  api?: StudioApiClient;
}

const INITIAL_FORM: StudioFormState = {
  workflowMode: 'application',
  includeResume: true,
  includeCoverLetter: false,
  networkingHandout: false,
  baselineStrategy: 'generalist_online_resume',
  baselineLanguages: [...ALL_BASELINE_LANGUAGES],
  role: '',
  company: '',
  country: '',
  eventName: '',
  jobDescription: '',
};

function deriveDocumentMode(form: StudioFormState): DocumentMode {
  if (form.workflowMode === 'baseline' || form.networkingHandout) {
    return 'resume';
  }
  if (form.includeResume && form.includeCoverLetter) {
    return 'both';
  }
  return form.includeCoverLetter ? 'cover_letter' : 'resume';
}

export function App({ api = studioApi }: AppProps) {
  const isDark = useSystemTheme();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [provider, setProvider] = useState<LLMProvider>('gemini');
  const userPickedProviderRef = useRef(false);

  const [form, setForm] = useState<StudioFormState>(INITIAL_FORM);
  const activeCategory = getWorkspaceCategory(form);
  const [workspaces, setWorkspaces] = useState<
    Record<WorkspaceCategory, CategoryWorkspace>
  >(createInitialWorkspaces);
  const [splitMode, setSplitMode] = useState<SplitMode>('split');
  const [compactPane, setCompactPane] = useState<CompactPane>('config');
  const [isBusy, setIsBusy] = useState(false);
  const [isImportingImages, setIsImportingImages] = useState(false);

  const [professionalId, setProfessionalId] = useState<string | null>(null);
  const [pendingClarification, setPendingClarification] = useState<{
    mode: 'full' | 'blueprint';
    questions: ClarificationQuestion[];
  } | null>(null);

  const activeWs = workspaces[activeCategory];
  const {
    docs,
    activeSlot,
    activeTab,
    activeBatchSlots,
    strategyResolution,
    resolvedRole,
    statusMessage,
    errorBanner,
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

  const setStatusMessage = useCallback(
    (message: string | null) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        statusMessage: message,
      }));
    },
    [targetCategory, updateWorkspace],
  );

  const setErrorBanner = useCallback(
    (message: string | null) => {
      updateWorkspace(targetCategory(), (prev) => ({
        ...prev,
        errorBanner: message,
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

  const loadHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const result = await api.fetchHealth();
      setHealth(result);
      setHealthError(null);
      if (!userPickedProviderRef.current) {
        const defaultProvider: LLMProvider =
          result.active_provider === 'gemini' && result.gemini_configured !== false
            ? 'gemini'
            : 'ollama';
        setProvider(defaultProvider);
      } else if (result.gemini_configured === false) {
        setProvider('ollama');
      }
    } catch (err) {
      setHealth(null);
      setHealthError(
        err instanceof Error ? err.message : 'Unable to reach FastAPI',
      );
    } finally {
      setCheckingHealth(false);
    }
  }, [api]);

  const handleProviderChange = useCallback((next: LLMProvider) => {
    userPickedProviderRef.current = true;
    setProvider(next);
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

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

  const effectiveStrategy: StrategyType =
    form.workflowMode === 'baseline'
      ? form.baselineStrategy
      : strategyResolution?.strategy ??
        (form.includeResume && form.networkingHandout
          ? 'networking_resume'
          : 'targeted_resume');

  const resolvedAppLanguage: LanguageCode =
    strategyResolution?.resolved_language ?? 'en';
  const activeDocType = getSlotDocumentType(activeSlot);
  const activeSlotLanguage = getSlotLanguage(activeSlot, resolvedAppLanguage);

  const effectiveCompany =
    form.workflowMode === 'baseline'
      ? 'none'
      : form.company.trim() || 'unknown-company';

  const effectiveCountry =
    form.workflowMode === 'baseline'
      ? 'none'
      : form.country.trim() || 'unknown-country';

  const effectiveRole =
    form.workflowMode === 'baseline'
      ? resolvedRole
      : form.role.trim() || resolvedRole;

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
    overrideMode?: DocumentMode,
    overrideStrategy?: RequestedStrategyType,
    overrideBaselineLang?: LanguageCode,
    clarificationBlock = '',
  ): GenerateRequest => {
    if (form.workflowMode === 'baseline') {
      const targetLangs = overrideBaselineLang
        ? [overrideBaselineLang]
        : form.baselineLanguages;
      return {
        document_type: 'resume',
        document_mode: 'resume',
        language: targetLangs[0] ?? 'en',
        languages: targetLangs,
        strategy: overrideStrategy ?? form.baselineStrategy,
        role: null,
        company: 'none',
        country: 'france',
        job_description: '',
        provider,
      };
    }

    const networking = isNetworkingMode(form);
    const mode: DocumentMode = overrideMode ?? deriveDocumentMode(form);
    const primaryType: DocumentType =
      mode === 'cover_letter' ? 'cover_letter' : 'resume';
    // Send the tier explicitly so job-posting boilerplate (e.g. "career fair")
    // never flips a standard application into a networking handout.
    const requestedStrategy: RequestedStrategyType =
      overrideStrategy ??
      (networking ? 'networking_resume' : 'targeted_resume');

    const parsedEventUrls = networking
      ? extractUrlsFromText(form.jobDescription)
      : [];
    const cleanedEventName = networking ? form.eventName.trim() : '';

    return {
      document_type: primaryType,
      document_mode: mode,
      language: 'auto',
      strategy: requestedStrategy,
      role: form.role.trim() || null,
      company: form.company.trim() || 'unknown-company',
      country: form.country.trim() || 'unknown-country',
      job_description: mergeClarificationsIntoJd(
        form.jobDescription,
        clarificationBlock,
      ),
      ...(cleanedEventName ? { event_name: cleanedEventName } : {}),
      ...(parsedEventUrls.length > 0 ? { event_urls: parsedEventUrls } : {}),
      provider,
    };
  };

  const startOperation = (): AbortController => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    runningCategoryRef.current = activeCategoryRef.current;
    isBusyRef.current = true;
    userPinnedSlotRef.current = false;
    runningSlotRef.current = null;
    setIsBusy(true);
    setErrorBanner(null);
    setBatchSaveSummary(null);
    setLocalExportSummary(null);
    return controller;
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
    userPinnedSlotRef.current = false;
    runningSlotRef.current = null;
    setDocs((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next) as WorkspaceSlotKey[]) {
        if (next[key].status === 'queued' || next[key].status === 'running') {
          next[key] = { ...next[key], status: 'idle' };
        }
      }
      return next;
    });
    setStatusMessage('Operation aborted.');
    isBusyRef.current = false;
    setIsBusy(false);
    setIsImportingImages(false);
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
          next[key] = { ...next[key], status: 'idle' };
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

  const applyExtractedImageContext = (extracted: {
    job_description: string;
    role: string;
    company: string;
    country: string;
    content_type?: string;
  }) => {
    const contentTagMap: Record<string, string> = {
      company_info: '[Company Info]',
      recruiter_message: '[Recruiter Message]',
      event_notes: '[Event / Fair Notes]',
    };
    const tag = extracted.content_type
      ? contentTagMap[extracted.content_type]
      : undefined;
    const block = tag
      ? `${tag}\n${extracted.job_description}`
      : extracted.job_description;

    setForm((prev) => ({
      ...prev,
      jobDescription: prev.jobDescription.trim()
        ? `${prev.jobDescription.trim()}\n\n${block}`
        : block,
      role: prev.role.trim() ? prev.role : extracted.role,
      company: prev.company.trim() ? prev.company : extracted.company,
      country: prev.country.trim() ? prev.country : extracted.country,
    }));
  };

  const handleImportImages = async (files: File[]) => {
    if (files.length === 0) {
      return;
    }
    const capped = files.slice(0, 5);
    setIsImportingImages(true);
    setErrorBanner(null);
    setStatusMessage(
      `Extracting context from ${capped.length} image${capped.length === 1 ? '' : 's'}...`,
    );
    try {
      const encoded = await Promise.all(capped.map(fileToDataUrl));
      const extracted = await api.extractJdFromImages({
        images: encoded,
        provider,
      });
      applyExtractedImageContext(extracted);
      setStatusMessage('Extracted context from image.');
    } catch (err) {
      setStatusMessage('Image extraction failed.');
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to extract text from image.',
      );
      void loadHealth();
    } finally {
      setIsImportingImages(false);
    }
  };

  const handleImportPdfFiles = async (files: File[]) => {
    if (files.length === 0) {
      return;
    }
    const capped = files.slice(0, 5);
    setIsImportingImages(true);
    setErrorBanner(null);
    setStatusMessage(
      `Extracting text from ${capped.length} PDF file${capped.length === 1 ? '' : 's'}...`,
    );
    try {
      const blocks: string[] = [];
      for (const file of capped) {
        const dataUrl = await fileToDataUrl(file);
        const extracted = await api.extractTextFromFile({
          filename: file.name,
          content_base64: dataUrl,
        });
        if (extracted.text.trim()) {
          blocks.push(`[PDF: ${file.name}]\n${extracted.text.trim()}`);
        }
      }
      if (blocks.length > 0) {
        const merged = blocks.join('\n\n');
        setForm((prev) => ({
          ...prev,
          jobDescription: prev.jobDescription.trim()
            ? `${prev.jobDescription.trim()}\n\n${merged}`
            : merged,
        }));
        setStatusMessage(
          `Imported text from ${blocks.length} PDF file${blocks.length === 1 ? '' : 's'}.`,
        );
      }
    } catch (err) {
      setStatusMessage('PDF extraction failed.');
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to extract text from PDF file.',
      );
      void loadHealth();
    } finally {
      setIsImportingImages(false);
    }
  };

  const handleImportLocalImagePaths = async (paths: string[]) => {
    if (paths.length === 0) {
      return;
    }
    const capped = paths.slice(0, 5);
    setIsImportingImages(true);
    setErrorBanner(null);
    setStatusMessage(
      `Extracting context from ${capped.length} pasted image${capped.length === 1 ? '' : 's'}...`,
    );
    try {
      const extracted = await api.extractJdFromImages({
        local_paths: capped,
        provider,
      });
      applyExtractedImageContext(extracted);
      setStatusMessage('Extracted context from pasted image file.');
    } catch (err) {
      setStatusMessage('Image extraction failed.');
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to extract text from pasted image file.',
      );
      void loadHealth();
    } finally {
      setIsImportingImages(false);
    }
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
      setStatusMessage(evt.data.message);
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

  const executeFullPipeline = async (clarificationBlock = '') => {
    if (getMissingRequiredFields(form).length > 0) {
      return;
    }
    const controller = startOperation();
    const request = buildGenerateRequest(
      undefined,
      undefined,
      undefined,
      clarificationBlock,
    );
    const targetSlots: WorkspaceSlotKey[] =
      form.workflowMode === 'baseline'
        ? form.baselineLanguages.map(baselineSlotKey)
        : request.document_mode === 'both'
          ? ['resume', 'cover_letter']
          : [request.document_type ?? 'resume'];

    setActiveBatchSlots(targetSlots);
    activeBatchRef.current = targetSlots;
    setActiveSlot(targetSlots[0]);
    setCompactPane('workspace');
    setStrategyResolution(null);
    setDocs((prev) => {
      const next = { ...prev };
      for (const slot of targetSlots) {
        next[slot] = {
          ...createEmptyDocSlot(),
          status: 'queued',
        };
      }
      return next;
    });
    setStatusMessage(
      form.workflowMode === 'baseline'
        ? `Starting baseline pipeline (${form.baselineLanguages.map((l) => l.toUpperCase()).join(', ')})...`
        : 'Researching company profile and starting pipeline...',
    );

    try {
      await api.streamPipeline(request, handleStreamEvent, controller.signal);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('Pipeline failed.');
        setErrorBanner(err instanceof Error ? err.message : 'Pipeline failed.');
        void loadHealth();
      }
    } finally {
      userPinnedSlotRef.current = false;
      runningSlotRef.current = null;
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const executeDraftBlueprint = async (clarificationBlock = '') => {
    if (getMissingRequiredFields(form).length > 0) {
      return;
    }
    const controller = startOperation();
    setActiveTab('blueprint');
    setCompactPane('workspace');
    setStrategyResolution(null);

    const targetSlots: WorkspaceSlotKey[] =
      form.workflowMode === 'baseline'
        ? form.baselineLanguages.map(baselineSlotKey)
        : deriveDocumentMode(form) === 'both'
          ? ['resume', 'cover_letter']
          : [deriveDocumentMode(form) === 'cover_letter' ? 'cover_letter' : 'resume'];

    setActiveBatchSlots(targetSlots);
    activeBatchRef.current = targetSlots;
    setActiveSlot(targetSlots[0]);
    setDocs((prev) => {
      const next = { ...prev };
      for (const slot of targetSlots) {
        next[slot] = {
          ...createEmptyDocSlot(),
          status: 'queued',
        };
      }
      return next;
    });

    try {
      if (form.workflowMode === 'baseline') {
        for (const lang of form.baselineLanguages) {
          const slot = baselineSlotKey(lang);
          focusSlot(slot);
          updateDoc(slot, (prev) => ({ ...prev, status: 'running' }));
          setStatusMessage(
            `Drafting Stage 1 blueprint (${lang.toUpperCase()})...`,
          );
          const res = await api.generateBlueprint(
            buildGenerateRequest('resume', form.baselineStrategy, lang),
            controller.signal,
          );
          setProfessionalId(res.professional_id);
          setResolvedRole(res.resolved_role);
          if (res.strategy_resolution) {
            setStrategyResolution(res.strategy_resolution);
          }
          updateDoc(slot, (prev) => ({
            ...prev,
            status: 'ready',
            strategyResolution: res.strategy_resolution ?? null,
            blueprint: res.blueprint,
            saveResult: null,
          }));
        }
        if (!userPinnedSlotRef.current) {
          setActiveSlot(targetSlots[0]);
        }
        setStatusMessage(
          form.baselineLanguages.length > 1
            ? 'All selected baseline blueprints are ready.'
            : 'Stage 1 blueprint ready. Review or edit, then run Stage 2.',
        );
        return;
      }

      const mode = deriveDocumentMode(form);
      if (mode === 'both') {
        focusSlot('resume');
        updateDoc('resume', (prev) => ({ ...prev, status: 'running' }));
        setStatusMessage('Drafting Stage 1 blueprint for Resume...');
        const resumeRes = await api.generateBlueprint(
          buildGenerateRequest('resume', undefined, undefined, clarificationBlock),
          controller.signal,
        );
        setProfessionalId(resumeRes.professional_id);
        setResolvedRole(resumeRes.resolved_role);
        if (resumeRes.strategy_resolution) {
          setStrategyResolution(resumeRes.strategy_resolution);
        }
        updateDoc('resume', (prev) => ({
          ...prev,
          status: 'ready',
          strategyResolution: resumeRes.strategy_resolution ?? null,
          blueprint: resumeRes.blueprint,
          saveResult: null,
        }));

        focusSlot('cover_letter');
        updateDoc('cover_letter', (prev) => ({ ...prev, status: 'running' }));
        setStatusMessage(
          'Drafting aligned Stage 1 blueprint for Cover Letter...',
        );
        const clReq = buildGenerateRequest(
          'cover_letter',
          resumeRes.strategy,
          undefined,
          clarificationBlock,
        );
        clReq.language = resumeRes.language;
        clReq.job_description = [
          mergeClarificationsIntoJd(form.jobDescription, clarificationBlock).trim(),
          `Reference Resume Blueprint (do NOT copy its resume structure — use strictly to keep project names, dates, and metrics consistent in your Cover Letter narrative):\n${resumeRes.blueprint}`,
        ]
          .filter(Boolean)
          .join('\n\n');
        const clRes = await api.generateBlueprint(clReq, controller.signal);
        updateDoc('cover_letter', (prev) => ({
          ...prev,
          status: 'ready',
          strategyResolution:
            clRes.strategy_resolution ?? resumeRes.strategy_resolution ?? null,
          blueprint: clRes.blueprint,
          saveResult: null,
        }));
        if (!userPinnedSlotRef.current) {
          setActiveSlot('resume');
        }
        setStatusMessage(
          'Resume and Cover Letter blueprints ready. Review or switch tabs, then generate LaTeX.',
        );
      } else {
        const targetSlot: WorkspaceSlotKey =
          mode === 'cover_letter' ? 'cover_letter' : 'resume';
        setActiveSlot(targetSlot);
        updateDoc(targetSlot, (prev) => ({ ...prev, status: 'running' }));
        setStatusMessage(
          `Running Stage 1 (Reasoner) for ${getSlotDisplayLabel(targetSlot)}...`,
        );
        const res = await api.generateBlueprint(
          buildGenerateRequest(targetSlot, undefined, undefined, clarificationBlock),
          controller.signal,
        );
        setProfessionalId(res.professional_id);
        setResolvedRole(res.resolved_role);
        if (res.strategy_resolution) {
          setStrategyResolution(res.strategy_resolution);
        }
        updateDoc(targetSlot, (prev) => ({
          ...prev,
          status: 'ready',
          strategyResolution: res.strategy_resolution ?? null,
          blueprint: res.blueprint,
          saveResult: null,
        }));
        setStatusMessage(
          'Stage 1 blueprint ready. Review or edit, then run Stage 2.',
        );
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('Blueprint draft failed.');
        setErrorBanner(
          err instanceof Error ? err.message : 'Blueprint draft failed.',
        );
        void loadHealth();
      }
    } finally {
      userPinnedSlotRef.current = false;
      runningSlotRef.current = null;
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const runWithClarificationCheck = async (runMode: 'full' | 'blueprint') => {
    if (getMissingRequiredFields(form).length > 0) {
      return;
    }
    if (form.workflowMode === 'application') {
      const previewReq = buildGenerateRequest();
      const check = await api.checkClarifications({
        document_type: previewReq.document_type,
        document_mode: previewReq.document_mode,
        strategy: previewReq.strategy,
        role: previewReq.role,
        company: previewReq.company,
        country: previewReq.country,
        job_description: previewReq.job_description,
        event_name: previewReq.event_name,
        event_urls: previewReq.event_urls,
        professional_id: professionalId,
      });
      if (check.questions.length > 0) {
        setPendingClarification({ mode: runMode, questions: check.questions });
        return;
      }
    }
    if (runMode === 'full') {
      await executeFullPipeline();
    } else {
      await executeDraftBlueprint();
    }
  };

  const handleRunFullPipeline = () => runWithClarificationCheck('full');
  const handleDraftBlueprint = () => runWithClarificationCheck('blueprint');

  const currentDoc = docs[activeSlot];

  const streamStage2ForSlot = async (
    targetSlot: WorkspaceSlotKey,
    signal: AbortSignal,
    options?: { switchToLatexOnOutput?: boolean },
  ): Promise<{ compiledOk: boolean; hadError: boolean }> => {
    const slotDoc = docs[targetSlot];
    const slotResolution = slotDoc.strategyResolution ?? strategyResolution;
    const slotLabel = getSlotDisplayLabel(targetSlot);
    const switchToLatex = options?.switchToLatexOnOutput ?? true;
    let hadError = false;
    let compiledOk = true;

    updateDoc(targetSlot, (prev) => ({ ...prev, status: 'running' }));
    setStatusMessage(`Running Stage 2 (Coder) for ${slotLabel}...`);

    await api.streamGenerateLatex(
      {
        blueprint: slotDoc.blueprint,
        document_type: getSlotDocumentType(targetSlot),
        language: getSlotLanguage(targetSlot, resolvedAppLanguage),
        strategy: slotResolution?.strategy ?? effectiveStrategy,
        role: effectiveRole,
        company: effectiveCompany,
        country: effectiveCountry,
        cultural_standard: slotResolution?.cultural_standard ?? null,
        compile_pdf: true,
        provider,
      },
      (evt) => {
        if (evt.event === 'status') {
          setStatusMessage(evt.data.message);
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

  const handleGenerateLatexFromBlueprint = async () => {
    if (!currentDoc.blueprint.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const controller = startOperation();
    try {
      const { hadError } = await streamStage2ForSlot(
        targetSlot,
        controller.signal,
      );
      if (!hadError) {
        setActiveTab('latex');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        updateDoc(targetSlot, (prev) => ({ ...prev, status: 'error' }));
        setStatusMessage('LaTeX generation failed.');
        setErrorBanner(
          err instanceof Error ? err.message : 'LaTeX generation failed.',
        );
        void loadHealth();
      }
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleGenerateAllLatexFromBlueprints = async (
    targetSlots: WorkspaceSlotKey[],
  ) => {
    const validSlots = targetSlots.filter(
      (key) => docs[key].blueprint.trim().length > 0,
    );
    if (validSlots.length === 0) {
      return;
    }
    const controller = startOperation();
    setActiveBatchSlots(validSlots);
    activeBatchRef.current = validSlots;
    setActiveSlot(validSlots[0]);
    setDocs((prev) => {
      const next = { ...prev };
      for (const slot of validSlots) {
        next[slot] = { ...next[slot], status: 'queued' };
      }
      return next;
    });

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
          { switchToLatexOnOutput: false },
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
          err instanceof Error ? err.message : 'LaTeX generation failed.',
        );
        void loadHealth();
      }
    } finally {
      userPinnedSlotRef.current = false;
      runningSlotRef.current = null;
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleCompile = async () => {
    if (isBusy || !currentDoc.latexCode.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const controller = startOperation();
    setStatusMessage(
      `Compiling ${getSlotDisplayLabel(targetSlot)} LaTeX with pdflatex...`,
    );
    try {
      const res = await api.compileLatex(
        {
          latex_code: currentDoc.latexCode,
          document_type: getSlotDocumentType(targetSlot),
          language: getSlotLanguage(targetSlot, resolvedAppLanguage),
          strategy: effectiveStrategy,
          role: effectiveRole,
          company: effectiveCompany,
          country: effectiveCountry,
        },
        controller.signal,
      );
      applyCompileOutcome(targetSlot, res);
      setStatusMessage(
        res.success
          ? `${getSlotDisplayLabel(targetSlot)} compiled (${res.page_count ?? '?'} page${res.page_count === 1 ? '' : 's'}).`
          : `Compilation reported ${res.diagnostics.length} error(s).`,
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStatusMessage('Compilation failed.');
        setErrorBanner(
          err instanceof Error ? err.message : 'Compilation failed.',
        );
        void loadHealth();
      }
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const repairSingleSlot = async (
    targetSlot: WorkspaceSlotKey,
    signal: AbortSignal,
    overrideFeedback?: string,
  ): Promise<CompileResponse | null> => {
    const slotDoc = docs[targetSlot];
    const feedback =
      overrideFeedback?.trim() ||
      slotDoc.fixFeedback.trim() ||
      (slotDoc.compileResult
        ? buildDefaultFixFeedback(slotDoc.compileResult)
        : '');
    if (!slotDoc.latexCode.trim() || !feedback) {
      return null;
    }

    updateDoc(targetSlot, (prev) => ({ ...prev, status: 'running' }));
    const slotResolution = slotDoc.strategyResolution ?? strategyResolution;
    const res = await api.fixLatex(
      {
        latex_code: slotDoc.latexCode,
        error_feedback: feedback,
        document_type: getSlotDocumentType(targetSlot),
        language: getSlotLanguage(targetSlot, resolvedAppLanguage),
        strategy: slotResolution?.strategy ?? effectiveStrategy,
        role: effectiveRole,
        company: effectiveCompany,
        country: effectiveCountry,
        cultural_standard: slotResolution?.cultural_standard ?? null,
        page_count: slotDoc.compileResult?.page_count ?? null,
        compile_pdf: true,
        provider,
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

  const handleFixWithAi = async () => {
    if (!currentDoc.latexCode.trim() || !currentDoc.fixFeedback.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const controller = startOperation();
    setStatusMessage(
      `Repairing ${getSlotDisplayLabel(targetSlot)} LaTeX with Coder...`,
    );
    try {
      const compileResult = await repairSingleSlot(targetSlot, controller.signal);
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
          err instanceof Error ? err.message : 'AI repair failed.',
        );
        void loadHealth();
      }
    } finally {
      userPinnedSlotRef.current = false;
      runningSlotRef.current = null;
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleFixBatchWithAi = async (targetSlots: WorkspaceSlotKey[]) => {
    const repairableSlots = targetSlots.filter((key) => {
      const slot = docs[key];
      const feedback =
        slot.fixFeedback.trim() ||
        (slot.compileResult ? buildDefaultFixFeedback(slot.compileResult) : '');
      return slot.latexCode.trim().length > 0 && feedback.length > 0;
    });
    if (repairableSlots.length === 0) {
      return;
    }

    const controller = startOperation();
    if (relevantBatchKeys.length === 0) {
      setActiveBatchSlots(repairableSlots);
      activeBatchRef.current = repairableSlots;
    }
    setDocs((prev) => {
      const next = { ...prev };
      for (const slot of repairableSlots) {
        next[slot] = { ...next[slot], status: 'queued' };
      }
      return next;
    });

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
          `Repairing ${getSlotDisplayLabel(slot)} LaTeX with Coder (${idx + 1}/${repairableSlots.length})...`,
        );
        const compileResult = await repairSingleSlot(slot, controller.signal);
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
          : `Batch repair finished; ${remainingIssues} document${remainingIssues === 1 ? '' : 's'} still need attention.`,
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        markActiveBatchFailed('Batch AI repair failed.');
        setErrorBanner(
          err instanceof Error ? err.message : 'Batch AI repair failed.',
        );
        void loadHealth();
      }
    } finally {
      userPinnedSlotRef.current = false;
      runningSlotRef.current = null;
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const persistSingleSlot = async (
    targetSlot: WorkspaceSlotKey,
    signal: AbortSignal,
    triggerPortfolioDeploy = true,
  ): Promise<SaveDocumentResponse | null> => {
    const slot = docs[targetSlot];
    const artifactId = slot.compileResult?.artifact_id;
    if (!artifactId || !slot.latexCode.trim()) {
      return null;
    }
    const res = await api.saveDocument(
      {
        professional_id: professionalId,
        document_type: getSlotDocumentType(targetSlot),
        language: getSlotLanguage(targetSlot, resolvedAppLanguage),
        strategy: effectiveStrategy,
        role: effectiveRole,
        company: effectiveCompany,
        country: effectiveCountry,
        blueprint: slot.blueprint,
        latex_code: slot.latexCode,
        artifact_id: artifactId,
        upload_to_cloudinary: true,
        trigger_portfolio_deploy: triggerPortfolioDeploy,
      },
      signal,
    );
    updateDoc(targetSlot, (prev) => ({
      ...prev,
      saveResult: res,
      savedArtifactId: artifactId,
    }));
    return res;
  };

  const handleSaveActive = async () => {
    if (!currentDoc.compileResult?.artifact_id || !currentDoc.latexCode.trim()) {
      return;
    }
    const targetSlot = activeSlot;
    const controller = startOperation();
    setStatusMessage(
      `Publishing ${getSlotDisplayLabel(targetSlot)} to Cloudinary and MongoDB...`,
    );
    try {
      await persistSingleSlot(targetSlot, controller.signal, true);
      setStatusMessage(`${getSlotDisplayLabel(targetSlot)} saved.`);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStatusMessage('Save failed.');
        setErrorBanner(err instanceof Error ? err.message : 'Save failed.');
        void loadHealth();
      }
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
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
    setStatusMessage(
      `Publishing ${labelList.join(', ')} to Cloudinary and MongoDB...`,
    );
    try {
      const savedMap = new Map<WorkspaceSlotKey, SaveDocumentResponse>();
      for (const slotKey of readySlots) {
        const existing = docs[slotKey].saveResult;
        if (
          existing &&
          docs[slotKey].savedArtifactId === docs[slotKey].compileResult?.artifact_id
        ) {
          savedMap.set(slotKey, existing);
        }
      }
      for (let idx = 0; idx < pendingSlots.length; idx += 1) {
        const slotKey = pendingSlots[idx];
        const isLast = idx === pendingSlots.length - 1;
        const res = await persistSingleSlot(slotKey, controller.signal, isLast);
        if (res) {
          savedMap.set(slotKey, res);
        }
      }
      const summaryItems = readySlots
        .map((slotKey) => {
          const res = savedMap.get(slotKey);
          if (!res) {
            return null;
          }
          return {
            slotKey,
            label: getSlotDisplayLabel(slotKey),
            recordId: res.record_id,
            pdfUrl: res.pdf_url,
            uploadedToCloudinary: res.uploaded_to_cloudinary,
          };
        })
        .filter((item): item is BatchSaveSummary['items'][number] => item !== null);
      const deployTriggered = Array.from(savedMap.values()).some(
        (res) => res.portfolio_deploy_triggered,
      );
      if (summaryItems.length > 1) {
        setBatchSaveSummary({ items: summaryItems, deployTriggered });
      }
      const formattedLabels =
        labelList.length === 2
          ? `${labelList[0]} & ${labelList[1]}`
          : labelList.join(', ');
      setStatusMessage(
        `Saved ${formattedLabels} to MongoDB and Cloudinary.`,
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setStatusMessage('Save failed.');
        setErrorBanner(err instanceof Error ? err.message : 'Save failed.');
        void loadHealth();
      }
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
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
        setStatusMessage('Local PDF export cancelled.');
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
        err instanceof Error ? err.message : 'Unable to save PDF locally.',
      );
    }
  };

  const pdfPreviewUrl = currentDoc.compileResult?.artifact_id
    ? api.getArtifactPdfUrl(currentDoc.compileResult.artifact_id)
    : null;
  const isSinglePageStrategy =
    activeDocType === 'cover_letter' || effectiveStrategy !== 'master_cv';

  const isSlotCompleted = (slotKey: WorkspaceSlotKey): boolean => {
    const slot = docs[slotKey];
    return slot.status === 'ready' || slot.status === 'error';
  };

  const completedBaselineSlots: WorkspaceSlotKey[] = ALL_BASELINE_LANGUAGES.map(
    baselineSlotKey,
  ).filter(isSlotCompleted);

  const completedAppSlots: WorkspaceSlotKey[] = (
    ['resume', 'cover_letter'] as const
  ).filter(isSlotCompleted);

  // Expose interactive workspace tabs ONLY after processing finishes AND ONLY
  // for documents that actually completed (never unfinished or queued slots).
  const switcherSlots: WorkspaceSlotKey[] = isBusy
    ? []
    : form.workflowMode === 'baseline'
      ? completedBaselineSlots.length > 1
        ? completedBaselineSlots
        : []
      : completedAppSlots.length > 1
        ? completedAppSlots
        : [];

  const readyBatchSlots: WorkspaceSlotKey[] =
    form.workflowMode === 'baseline'
      ? completedBaselineSlots.filter((key) =>
          Boolean(docs[key].compileResult?.artifact_id),
        )
      : completedAppSlots.filter((key) =>
          Boolean(docs[key].compileResult?.artifact_id),
        );

  const needsFixBatchSlots: WorkspaceSlotKey[] = (
    form.workflowMode === 'baseline'
      ? ALL_BASELINE_LANGUAGES.map(baselineSlotKey)
      : (['resume', 'cover_letter'] as const)
  ).filter((key) => {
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

  const readyBlueprintSlots: WorkspaceSlotKey[] =
    form.workflowMode === 'baseline'
      ? ALL_BASELINE_LANGUAGES.map(baselineSlotKey).filter(
          (key) => docs[key].blueprint.trim().length > 0,
        )
      : (['resume', 'cover_letter'] as const).filter(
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
    isBusy || hasAnyCategoryOutput || Boolean(statusMessage) || isImportingImages;
  const isInspectingCompletedDuringRun = isBusy && isSlotCompleted(activeSlot);
  const activeRunningSlot: WorkspaceSlotKey | null =
    relevantBatchKeys.find((key) => docs[key].status === 'running') ??
    runningSlotRef.current;

  const handleSelectProcessItem = (rawKey: string) => {
    const slotKey = rawKey as WorkspaceSlotKey;
    if (!docs[slotKey] || !isSlotCompleted(slotKey)) {
      return;
    }
    if (isBusy) {
      userPinnedSlotRef.current = true;
    }
    setActiveSlot(slotKey);
    setActiveTab(docs[slotKey].latexCode.trim().length > 0 ? 'latex' : 'blueprint');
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

  const batchProcessItems: ProcessItemSummary[] = relevantBatchKeys.map(
    (key) => ({
      key,
      label: getSlotDisplayLabel(key),
      documentType: getSlotDocumentType(key),
      status: docs[key].status,
      resolution: docs[key].strategyResolution,
      pageCount: docs[key].compileResult?.page_count ?? null,
      pageOverflow: Boolean(docs[key].compileResult?.page_overflow),
    }),
  );

  return (
    <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-surface-base text-text-primary">
      <StudioHeader
        health={health}
        healthError={healthError}
        checkingHealth={checkingHealth}
        provider={provider}
        onProviderChange={handleProviderChange}
        providerDisabled={isBusy || isImportingImages}
        onRefreshHealth={() => void loadHealth()}
      />

      <div
        role="tablist"
        aria-label="Compact window pane switcher"
        className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-border-subtle bg-surface-panel p-2 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={compactPane === 'config'}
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
          isImportingImages={isImportingImages}
          className={compactPane === 'config' ? 'flex flex-1 lg:flex-none' : 'hidden lg:flex'}
          onChange={handleFormChange}
          onImportImages={(files) => void handleImportImages(files)}
          onImportPdfFiles={(files) => void handleImportPdfFiles(files)}
          onImportLocalImagePaths={(paths) =>
            void handleImportLocalImagePaths(paths)
          }
          onRunFullPipeline={() => void handleRunFullPipeline()}
          onDraftBlueprint={() => void handleDraftBlueprint()}
          onCancel={handleCancel}
        />

        <main
          className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${
            compactPane === 'workspace' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {showWorkspaceToolbar && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-panel px-3 py-2 sm:px-4">
              {isBusy ? (
              <div
                data-testid="workspace-processing-bar"
                className="flex w-full flex-wrap items-center justify-between gap-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    role="status"
                    className="inline-flex cursor-text select-text items-center gap-2 text-xs font-medium text-text-primary"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    {statusMessage ?? 'Processing document pipeline...'}
                  </span>

                  {isInspectingCompletedDuringRun && (
                    <>
                      <span
                        data-testid="readonly-inspection-badge"
                        className="inline-flex cursor-text select-text items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"
                      >
                        Read-only ({getSlotDisplayLabel(activeSlot)})
                      </span>

                      {hasLatexOutput && (
                        <div className="flex items-center gap-1 rounded-lg bg-surface-elevated p-0.5">
                          <button
                            type="button"
                            onClick={() => setActiveTab('blueprint')}
                            className={`inline-flex select-none items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              activeTab === 'blueprint'
                                ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                                : 'cursor-pointer text-text-muted hover:text-text-primary'
                            }`}
                          >
                            <FileText className="h-3 w-3" />
                            1. Reasoner Blueprint
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('latex')}
                            className={`inline-flex select-none items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              activeTab === 'latex'
                                ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                                : 'cursor-pointer text-text-muted hover:text-text-primary'
                            }`}
                          >
                            <Code2 className="h-3 w-3" />
                            2. LaTeX &amp; Preview
                          </button>
                        </div>
                      )}

                      {activeTab === 'latex' && hasLatexOutput && (
                        <div
                          role="group"
                          aria-label="Workspace layout mode"
                          className="flex items-center gap-0.5 rounded-lg bg-surface-elevated p-0.5"
                        >
                          {(
                            [
                              { id: 'editor', icon: Code2, label: 'Editor only' },
                              { id: 'split', icon: Columns2, label: 'Split view' },
                              { id: 'preview', icon: Eye, label: 'Preview only' },
                            ] as const
                          ).map(({ id, icon: Icon, label }) => (
                            <button
                              key={id}
                              type="button"
                              aria-label={label}
                              title={label}
                              onClick={() => setSplitMode(id)}
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                                splitMode === id
                                  ? 'cursor-default bg-surface-panel text-text-primary shadow-xs'
                                  : 'cursor-pointer text-text-muted hover:text-text-primary'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </button>
                          ))}
                        </div>
                      )}

                      {activeRunningSlot && activeRunningSlot !== activeSlot && (
                        <button
                          type="button"
                          onClick={handleFollowLive}
                          className="inline-flex cursor-pointer select-none items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:border-accent/50 hover:text-text-primary"
                        >
                          Follow live ({getSlotDisplayLabel(activeRunningSlot)})
                        </button>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-500 transition-colors hover:bg-red-500/20"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Abort
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {switcherSlots.length > 1 && (
                    <div
                      role="tablist"
                      aria-label="Active document workspace"
                      className="flex items-center gap-1 rounded-lg bg-surface-elevated p-1"
                    >
                      {switcherSlots.map((slotKey) => {
                        const slot = docs[slotKey];
                        const comp = slot.compileResult;
                        const badge = comp
                          ? comp.success
                            ? comp.page_overflow
                              ? `${comp.page_count ?? '?'}p!`
                              : `${comp.page_count ?? '?'}p`
                            : 'Err'
                          : null;
                        return (
                          <button
                            key={slotKey}
                            type="button"
                            role="tab"
                            aria-selected={activeSlot === slotKey}
                            onClick={() => setActiveSlot(slotKey)}
                            className={`inline-flex select-none items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                              activeSlot === slotKey
                                ? 'cursor-default bg-accent text-white shadow-sm'
                                : 'cursor-pointer text-text-secondary hover:text-text-primary'
                            }`}
                          >
                            {getSlotDisplayLabel(slotKey)}
                            {badge && (
                              <span
                                className={`rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                  activeSlot === slotKey
                                    ? 'bg-white/20 text-white'
                                    : comp?.success && !comp.page_overflow
                                      ? 'bg-emerald-500/15 text-emerald-500'
                                      : 'bg-amber-500/20 text-amber-500'
                                }`}
                              >
                                {badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {hasAnyCategoryOutput && (
                    <div className="flex items-center gap-1 rounded-lg bg-surface-elevated p-1">
                      <button
                        type="button"
                        onClick={() => setActiveTab('blueprint')}
                        className={`inline-flex select-none items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                          activeTab === 'blueprint'
                            ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                            : 'cursor-pointer text-text-muted hover:text-text-primary'
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        1. Reasoner Blueprint
                      </button>
                      {(hasLatexOutput || anySlotHasLatex) && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('latex')}
                          className={`inline-flex select-none items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                            activeTab === 'latex'
                              ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                              : 'cursor-pointer text-text-muted hover:text-text-primary'
                          }`}
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          2. LaTeX &amp; Preview
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {statusMessage && (
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 text-xs text-text-secondary ${
                        isImportingImages
                          ? 'cursor-progress'
                          : 'cursor-text select-text'
                      }`}
                    >
                      {isImportingImages && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                      )}
                      {statusMessage}
                    </span>
                  )}

                  {activeTab === 'latex' && hasLatexOutput && (
                    <>
                      <div
                        role="group"
                        aria-label="Workspace layout mode"
                        className="flex items-center gap-0.5 rounded-lg bg-surface-elevated p-0.5"
                      >
                        {(
                          [
                            { id: 'editor', icon: Code2, label: 'Editor only' },
                            { id: 'split', icon: Columns2, label: 'Split view' },
                            { id: 'preview', icon: Eye, label: 'Preview only' },
                          ] as const
                        ).map(({ id, icon: Icon, label }) => (
                          <button
                            key={id}
                            type="button"
                            aria-label={label}
                            title={label}
                            onClick={() => setSplitMode(id)}
                            className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md transition-colors ${
                              splitMode === id
                                ? 'bg-surface-panel text-text-primary shadow-xs'
                                : 'text-text-muted hover:text-text-primary'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={!currentDoc.latexCode.trim()}
                        onClick={() => void handleCompile()}
                        className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Hammer className="h-3.5 w-3.5" />
                        Recompile
                      </button>

                      {needsFixBatchSlots.length > 1 && (
                        <button
                          type="button"
                          data-testid="batch-fix-ai-toolbar-button"
                          onClick={() =>
                            void handleFixBatchWithAi(needsFixBatchSlots)
                          }
                          className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 transition-colors enabled:hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-45 dark:text-amber-400"
                        >
                          <Wrench className="h-3.5 w-3.5" />
                          {batchFixLabel}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={!currentDoc.compileResult?.artifact_id}
                        title="Export the active PDF to a local folder"
                        onClick={() => void handleSaveLocalPdfs([activeSlot])}
                        className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export PDF
                      </button>

                      {readyBatchSlots.length > 1 && (
                        <button
                          type="button"
                          title="Export all compiled PDFs in this batch to one local folder"
                          onClick={() => void handleSaveLocalPdfs(readyBatchSlots)}
                          className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <FolderDown className="h-3.5 w-3.5" />
                          {form.workflowMode === 'baseline'
                            ? `Export All PDFs (${readyBatchSlots.length})`
                            : 'Export Both PDFs'}
                        </button>
                      )}

                      {readyBatchSlots.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleSaveBatch(readyBatchSlots)}
                          className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors enabled:hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {form.workflowMode === 'baseline'
                            ? `Save All (${readyBatchSlots.length})`
                            : 'Save Both'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={!currentDoc.compileResult?.artifact_id}
                        onClick={() => void handleSaveActive()}
                        className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save &amp; Publish
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
            </div>
          )}

          {(isBusy || hasAnyCategoryOutput) &&
            (activeSlotResolution || batchProcessItems.length > 1) && (
              <StrategyBanner
              resolution={activeSlotResolution}
              documentType={activeDocType}
              activeLabel={getSlotDisplayLabel(activeSlot)}
              processItems={batchProcessItems}
              isRunning={isBusy}
              activeKey={activeSlot}
              onSelectProcessItem={handleSelectProcessItem}
            />
          )}

          {errorBanner && (
            <ErrorAlertBanner
              message={errorBanner}
              provider={provider}
              geminiConfigured={health?.gemini_configured !== false}
              providerDisabled={isBusy || isImportingImages}
              onSwitchProvider={handleProviderChange}
              onDismiss={() => setErrorBanner(null)}
            />
          )}

          {batchSaveSummary ? (
            <div
              role="status"
              data-testid="batch-save-banner"
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500 dark:text-emerald-400"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="cursor-text select-text font-medium">
                Saved{' '}
                {batchSaveSummary.items.length === 2
                  ? `${batchSaveSummary.items[0].label} & ${batchSaveSummary.items[1].label}`
                  : batchSaveSummary.items.map((item) => item.label).join(', ')}{' '}
                to MongoDB &amp; Cloudinary
              </span>
              {batchSaveSummary.items.map((item) =>
                item.uploadedToCloudinary ? (
                  <a
                    key={item.slotKey}
                    href={item.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(event) => {
                      if (openViaTauriIfAvailable(item.pdfUrl)) {
                        event.preventDefault();
                      }
                    }}
                    className="cursor-pointer underline hover:opacity-80"
                  >
                    Open {item.label} PDF
                  </a>
                ) : (
                  <span
                    key={item.slotKey}
                    className="cursor-text select-text opacity-85"
                  >
                    {item.label} ({item.recordId})
                  </span>
                ),
              )}
              {batchSaveSummary.deployTriggered && (
                <span className="cursor-text select-text rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold">
                  pllima.com deploy triggered
                </span>
              )}
            </div>
          ) : (
            currentDoc.saveResult && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-3 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500 dark:text-emerald-400"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="cursor-text select-text">
                  {getSlotDisplayLabel(activeSlot)} saved to MongoDB (
                  {currentDoc.saveResult.record_id})
                </span>
                {currentDoc.saveResult.uploaded_to_cloudinary && (
                  <a
                    href={currentDoc.saveResult.pdf_url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(event) => {
                      if (
                        currentDoc.saveResult &&
                        openViaTauriIfAvailable(currentDoc.saveResult.pdf_url)
                      ) {
                        event.preventDefault();
                      }
                    }}
                    className="cursor-pointer underline hover:opacity-80"
                  >
                    Open Cloudinary PDF
                  </a>
                )}
                {currentDoc.saveResult.portfolio_deploy_triggered && (
                  <span className="cursor-text select-text rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold">
                    pllima.com deploy triggered
                  </span>
                )}
              </div>
            )
          )}

          {localExportSummary && (
            <div
              role="status"
              data-testid="local-export-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-sky-700 dark:text-sky-300"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <FolderDown className="h-4 w-4 shrink-0" />
                <span className="cursor-text select-text font-medium">
                  {localExportSummary.count > 1
                    ? `Saved ${localExportSummary.count} PDFs locally to ${localExportSummary.destinationDir}`
                    : `Saved ${localExportSummary.savedFiles[0] ?? 'PDF'} locally to ${localExportSummary.destinationDir}`}
                </span>
                {localExportSummary.mode === 'tauri_folder' && (
                  <button
                    type="button"
                    onClick={() =>
                      void openLocalFolderViaTauri(
                        localExportSummary.destinationDir,
                      )
                    }
                    className="inline-flex cursor-pointer select-none items-center gap-1 rounded border border-sky-500/35 bg-surface-panel px-2 py-0.5 text-[11px] font-semibold text-text-primary transition-colors hover:border-accent/50"
                  >
                    <FolderOpen className="h-3 w-3" />
                    Open Folder
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss local export banner"
                onClick={() => setLocalExportSummary(null)}
                className="inline-flex h-5 w-5 shrink-0 cursor-pointer select-none items-center justify-center rounded opacity-70 transition-opacity hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'blueprint' ? (
            hasBlueprintOutput ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="cursor-text select-text text-sm font-semibold text-text-primary">
                      {activeDocType === 'cover_letter'
                        ? 'Stage 1 Cover Letter Blueprint'
                        : `Stage 1 Tagged Blueprint (${getSlotDisplayLabel(activeSlot)})`}
                    </h2>
                    <p className="cursor-text select-text text-xs text-text-muted">
                      {activeDocType === 'cover_letter' ? (
                        'Review or refine the planned narrative angle, employer hooks, and verified proof points before generating LaTeX.'
                      ) : (
                        <>
                          Inspect or adjust{' '}
                          <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.2 text-[10px] font-bold tracking-wide text-emerald-600 dark:text-emerald-400">
                            TARGET MATCH
                          </span>{' '}
                          and{' '}
                          <span className="inline-flex items-center rounded-full border border-border-subtle bg-surface-elevated px-1.5 py-0.2 text-[10px] font-bold tracking-wide text-text-secondary">
                            SECONDARY ENTRY
                          </span>{' '}
                          selections before generating LaTeX.
                        </>
                      )}
                    </p>
                  </div>
                  {!isBusy && (
                    <div className="flex flex-wrap items-center gap-2">
                      {readyBlueprintSlots.length > 1 ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleGenerateLatexFromBlueprint()
                            }
                            className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-2 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            Generate LaTeX ({getSlotDisplayLabel(activeSlot)})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleGenerateAllLatexFromBlueprints(
                                readyBlueprintSlots,
                              )
                            }
                            className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {form.workflowMode === 'baseline'
                              ? `Generate All LaTeX (${readyBlueprintSlots.length})`
                              : 'Generate Both LaTeX'}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void handleGenerateLatexFromBlueprint()
                          }
                          className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Generate LaTeX from Blueprint
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <BlueprintViewer
                  value={currentDoc.blueprint}
                  readOnly={isBusy}
                  onChange={(nextValue) =>
                    updateDoc(activeSlot, (prev) => ({
                      ...prev,
                      blueprint: nextValue,
                    }))
                  }
                />
              </div>
            ) : isBusy ? (
              <div
                data-testid="blueprint-processing-state"
                className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
              >
                <Loader2 className="h-7 w-7 animate-spin text-accent" />
                <div className="space-y-1">
                  <p className="cursor-text select-text text-sm font-semibold text-text-primary">
                    {statusMessage ?? `Preparing ${getSlotDisplayLabel(activeSlot)}...`}
                  </p>
                  <p className="cursor-text select-text text-xs text-text-muted">
                    The Stage 1 blueprint will appear here once the Reasoner completes.
                  </p>
                </div>
              </div>
            ) : (
              <div
                data-testid="blueprint-empty-state"
                className="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-text-muted"
              >
                <FileText className="h-9 w-9 opacity-35" />
                <p className="cursor-text select-text text-sm font-medium text-text-secondary">
                  {categoryEmptyCopy.title}
                </p>
                <p className="max-w-sm cursor-text select-text text-xs leading-relaxed">
                  {categoryEmptyCopy.description}
                </p>
              </div>
            )
          ) : isBusy && !hasLatexOutput ? (
            <div
              data-testid="latex-processing-state"
              className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
            >
              <Loader2 className="h-7 w-7 animate-spin text-accent" />
              <div className="space-y-1">
                <p className="cursor-text select-text text-sm font-semibold text-text-primary">
                  {statusMessage ?? `Generating ${getSlotDisplayLabel(activeSlot)}...`}
                </p>
                <p className="cursor-text select-text text-xs text-text-muted">
                  LaTeX source, PDF preview, and compiler diagnostics will appear here once
                  Stage 2 finishes.
                </p>
              </div>
            </div>
          ) : !hasLatexOutput ? (
            <div
              data-testid="latex-empty-state"
              className="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-text-muted"
            >
              <Code2 className="h-9 w-9 opacity-35" />
              <p className="cursor-text select-text text-sm font-medium text-text-secondary">
                No LaTeX generated for {getSlotDisplayLabel(activeSlot)} yet
              </p>
              <p className="max-w-sm cursor-text select-text text-xs leading-relaxed">
                Generate LaTeX from the Stage 1 blueprint or run the full pipeline to
                inspect the source code and compiled PDF preview.
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div
                className={`grid min-h-0 flex-1 gap-3 overflow-hidden p-3 ${
                  splitMode === 'split'
                    ? 'grid-cols-1 xl:grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                {splitMode !== 'preview' && (
                  <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel">
                    <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
                      <span className="cursor-text select-text text-xs font-semibold text-text-primary">
                        {getSlotDisplayLabel(activeSlot)} LaTeX Source (
                        {activeSlotLanguage.toUpperCase()} • CodeMirror 6)
                      </span>
                      <span className="cursor-text select-text text-[11px] text-text-muted">
                        {isBusy ? 'Read-only during active run' : 'Ctrl+Enter to recompile'}
                      </span>
                    </div>
                    <div className="min-h-0 flex-1">
                      <LatexEditor
                        value={currentDoc.latexCode}
                        onChange={(value) =>
                          updateDoc(activeSlot, (prev) => ({
                            ...prev,
                            latexCode: value,
                          }))
                        }
                        diagnostics={currentDoc.compileResult?.diagnostics ?? []}
                        isDark={isDark}
                        readOnly={isBusy}
                        focusRequest={currentDoc.focusRequest}
                        onCompileShortcut={() => void handleCompile()}
                      />
                    </div>
                  </div>
                )}

                {splitMode !== 'editor' && (
                  <PdfPreview
                    pdfUrl={pdfPreviewUrl}
                    pageCount={currentDoc.compileResult?.page_count ?? null}
                    pageOverflow={Boolean(
                      currentDoc.compileResult?.page_overflow,
                    )}
                    isSinglePageStrategy={isSinglePageStrategy}
                    maxPages={currentDoc.compileResult?.max_pages}
                    compileSuccess={
                      currentDoc.compileResult
                        ? currentDoc.compileResult.success
                        : null
                    }
                  />
                )}
              </div>

              <DiagnosticsDrawer
                compileResult={currentDoc.compileResult}
                fixFeedback={currentDoc.fixFeedback}
                onChangeFixFeedback={(value) =>
                  updateDoc(activeSlot, (prev) => ({
                    ...prev,
                    fixFeedback: value,
                  }))
                }
                onRunFix={() => void handleFixWithAi()}
                batchFixCount={needsFixBatchSlots.length}
                batchFixLabel={batchFixLabel}
                onRunBatchFix={() =>
                  void handleFixBatchWithAi(needsFixBatchSlots)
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
                isBusy={isBusy}
                hasLatex={Boolean(currentDoc.latexCode.trim())}
              />
            </div>
          )}
        </main>
      </div>

      {pendingClarification && (
        <ClarificationDialog
          questions={pendingClarification.questions}
          actionLabel={
            pendingClarification.mode === 'full' ? 'Generate' : 'Draft Blueprint'
          }
          onConfirm={(clarificationBlock) => {
            const nextMode = pendingClarification.mode;
            setPendingClarification(null);
            if (nextMode === 'full') {
              void executeFullPipeline(clarificationBlock);
            } else {
              void executeDraftBlueprint(clarificationBlock);
            }
          }}
          onSkip={() => {
            const nextMode = pendingClarification.mode;
            setPendingClarification(null);
            if (nextMode === 'full') {
              void executeFullPipeline();
            } else {
              void executeDraftBlueprint();
            }
          }}
          onCancel={() => setPendingClarification(null)}
        />
      )}
    </div>
  );
}

export default App;
