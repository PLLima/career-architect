import type {
  CompileResponse,
  DocumentType,
  GeminiTier,
  LanguageCode,
  RecordedApplication,
  SaveDocumentResponse,
  StrategyResolution,
} from '../api/types';
import type { EditorFocusRequest } from '../components/LatexEditor';
import type { LocalExportResult } from './localExport';
import type { DocumentTarget } from './documentDetails';
import type { StudioFormState } from './formValidation';
import type { RunProgress } from './runProgress';
import type { StudioRun } from './studioRun';

export type WorkspaceTab = 'blueprint' | 'latex';
export type SplitMode = 'split' | 'editor' | 'preview';
export type CompactPane = 'config' | 'workspace';
export type WorkspaceCategory =
  | 'targeted'
  | 'networking'
  | 'generalist'
  | 'master';
export type WorkspaceSlotKey =
  | 'resume'
  | 'cover_letter'
  | 'baseline:en'
  | 'baseline:fr'
  | 'baseline:pt-br';

/** Where a document of a run stands. */
export type ProcessItemStatus = 'idle' | 'queued' | 'running' | 'ready' | 'error';

export interface DocumentSlotState {
  status: ProcessItemStatus;
  /** The position or event it was written for, which the form may no longer describe. */
  target: DocumentTarget | null;
  strategyResolution: StrategyResolution | null;
  blueprint: string;
  /** The entries the blueprint was written with; none once it is edited by hand. */
  entryIds: string[];
  latexCode: string;
  compileResult: CompileResponse | null;
  saveResult: SaveDocumentResponse | null;
  savedArtifactId: string | null;
  /** The plan as it was saved: one edited since is work that nobody has published. */
  savedBlueprint: string | null;
  fixFeedback: string;
  focusRequest: EditorFocusRequest | null;
}

export interface BatchSaveSummary {
  items: Array<{
    slotKey: WorkspaceSlotKey;
    label: string;
    uploadedToCloudinary: boolean;
    application?: RecordedApplication | null;
    applicationProblem?: string;
  }>;
  deployTriggered: boolean;
  deployProblem?: string;
}

export interface CategoryWorkspace {
  docs: Record<WorkspaceSlotKey, DocumentSlotState>;
  activeSlot: WorkspaceSlotKey;
  activeTab: WorkspaceTab;
  activeBatchSlots: WorkspaceSlotKey[];
  /** The last run started here, which goes on where it was when it ended early. */
  run: StudioRun | null;
  strategyResolution: StrategyResolution | null;
  resolvedRole: string;
  statusMessage: string | null;
  /** Set while a run reports numbered steps. */
  progress: RunProgress | null;
  errorBanner: string | null;
  errorGeminiTier: GeminiTier | null;
  activeGeminiTier: GeminiTier;
  hasRetryAction: boolean;
  batchSaveSummary: BatchSaveSummary | null;
  localExportSummary: LocalExportResult | null;
}

export function createEmptyDocSlot(target: DocumentTarget | null = null): DocumentSlotState {
  return {
    status: 'idle',
    target,
    strategyResolution: null,
    blueprint: '',
    entryIds: [],
    latexCode: '',
    compileResult: null,
    saveResult: null,
    savedArtifactId: null,
    savedBlueprint: null,
    fixFeedback: '',
    focusRequest: null,
  };
}

function createCategoryWorkspace(
  category: WorkspaceCategory,
): CategoryWorkspace {
  const isBaseline = category === 'generalist' || category === 'master';
  return {
    docs: {
      resume: createEmptyDocSlot(),
      cover_letter: createEmptyDocSlot(),
      'baseline:en': createEmptyDocSlot(),
      'baseline:fr': createEmptyDocSlot(),
      'baseline:pt-br': createEmptyDocSlot(),
    },
    activeSlot: isBaseline ? 'baseline:en' : 'resume',
    activeTab: 'blueprint',
    activeBatchSlots: [],
    run: null,
    strategyResolution: null,
    resolvedRole:
      category === 'master'
        ? 'master-cv'
        : category === 'generalist'
          ? 'generalist-online-resume'
          : 'role',
    statusMessage: null,
    progress: null,
    errorBanner: null,
    errorGeminiTier: null,
    activeGeminiTier: 'paid',
    hasRetryAction: false,
    batchSaveSummary: null,
    localExportSummary: null,
  };
}

export function createInitialWorkspaces(): Record<
  WorkspaceCategory,
  CategoryWorkspace
> {
  return {
    targeted: createCategoryWorkspace('targeted'),
    networking: createCategoryWorkspace('networking'),
    generalist: createCategoryWorkspace('generalist'),
    master: createCategoryWorkspace('master'),
  };
}

export function getWorkspaceCategory(form: StudioFormState): WorkspaceCategory {
  if (form.workflowMode === 'baseline') {
    return form.baselineStrategy === 'master_cv' ? 'master' : 'generalist';
  }
  return form.networkingHandout ? 'networking' : 'targeted';
}

export function baselineSlotKey(lang: LanguageCode): WorkspaceSlotKey {
  return `baseline:${lang}`;
}

export function isBaselineSlot(slot: WorkspaceSlotKey): boolean {
  return slot.startsWith('baseline:');
}

export function getSlotDocumentType(slot: WorkspaceSlotKey): DocumentType {
  return slot === 'cover_letter' ? 'cover_letter' : 'resume';
}

export function getSlotLanguage(
  slot: WorkspaceSlotKey,
  fallback: LanguageCode,
): LanguageCode {
  if (slot === 'baseline:en') {
    return 'en';
  }
  if (slot === 'baseline:fr') {
    return 'fr';
  }
  if (slot === 'baseline:pt-br') {
    return 'pt-br';
  }
  return fallback;
}

export function getSlotDisplayLabel(slot: WorkspaceSlotKey): string {
  switch (slot) {
    case 'resume':
      return 'Resume';
    case 'cover_letter':
      return 'Cover Letter';
    case 'baseline:en':
      return 'EN';
    case 'baseline:fr':
      return 'FR';
    case 'baseline:pt-br':
      return 'PT-BR';
  }
}

export function workspaceHasOutput(ws: CategoryWorkspace): boolean {
  return Object.values(ws.docs).some(
    (slot) =>
      slot.blueprint.trim().length > 0 ||
      slot.latexCode.trim().length > 0 ||
      slot.status !== 'idle',
  );
}

export function getCategoryEmptyCopy(category: WorkspaceCategory): {
  title: string;
  description: string;
} {
  switch (category) {
    case 'targeted':
      return {
        title: 'Ready to draft a tailored application',
        description:
          'Fill in the job title, company, country, and job description, then generate your documents.',
      };
    case 'networking':
      return {
        title: 'Ready to build a Networking Handout',
        description:
          'Enter the event or company details to generate a concise one-page resume to hand out in person.',
      };
    case 'generalist':
      return {
        title: 'No Generalist Online Resumes generated yet',
        description:
          'Select your target languages and click Generate Generalist Resumes to build privacy-safe public resumes for pllima.com.',
      };
    case 'master':
      return {
        title: 'No Master Reference CVs generated yet',
        description:
          'Select your target languages and click Generate Master CVs to compile your complete reference CVs.',
      };
  }
}
