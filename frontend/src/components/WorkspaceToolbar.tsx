import {
  Code2,
  Columns2,
  Download,
  Eye,
  FileText,
  FolderDown,
  Hammer,
  Loader2,
  Save,
  Square,
  Wrench,
} from 'lucide-react';
import type { WorkflowMode } from '../utils/formValidation';
import { type RunProgress, stepLabel } from '../utils/runProgress';
import {
  type DocumentSlotState,
  type SplitMode,
  type WorkspaceSlotKey,
  type WorkspaceTab,
  getSlotDisplayLabel,
} from '../utils/workspaceState';
import { type DocumentTab, DocumentSwitcher } from './DocumentSwitcher';

const SPLIT_LAYOUT_OPTIONS = [
  { id: 'editor', icon: Code2, label: 'Editor only' },
  { id: 'split', icon: Columns2, label: 'Split view' },
  { id: 'preview', icon: Eye, label: 'Preview only' },
] as const;

interface StageTabToggleProps {
  activeTab: WorkspaceTab;
  showLatexTab: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
}

const STAGES = [
  { id: 'blueprint', icon: FileText, label: '1. Blueprint' },
  { id: 'latex', icon: Code2, label: '2. LaTeX & PDF' },
] as const;

/** The two stages of a document: the plan the model wrote, then its LaTeX and PDF. */
function StageTabToggle({ activeTab, showLatexTab, onSelectTab }: StageTabToggleProps) {
  return (
    <div
      role="group"
      aria-label="Document stage"
      className="flex items-center gap-1 rounded-lg bg-surface-elevated p-1"
    >
      {STAGES.filter(({ id }) => id === 'blueprint' || showLatexTab).map(
        ({ id, icon: Icon, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={activeTab === id}
            onClick={() => onSelectTab(id)}
            className={`inline-flex select-none items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === id
                ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                : 'cursor-pointer text-text-muted hover:text-text-primary'
            }`}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5" />
            {label}
          </button>
        ),
      )}
    </div>
  );
}

interface SplitModeToggleProps {
  splitMode: SplitMode;
  onChangeSplitMode: (mode: SplitMode) => void;
}

function SplitModeToggle({ splitMode, onChangeSplitMode }: SplitModeToggleProps) {
  return (
    <div
      role="group"
      aria-label="Workspace layout mode"
      className="flex items-center gap-0.5 rounded-lg bg-surface-elevated p-1"
    >
      {SPLIT_LAYOUT_OPTIONS.map(({ id, icon: Icon, label }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={splitMode === id}
          onClick={() => onChangeSplitMode(id)}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
            splitMode === id
              ? 'cursor-default bg-surface-panel text-text-primary shadow-xs ring-1 ring-border-subtle'
              : 'cursor-pointer text-text-muted hover:text-text-primary'
          }`}
        >
          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

const SECONDARY_BUTTON =
  'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45';

export interface WorkspaceToolbarProps {
  isBusy: boolean;
  isProcessingAttachments: boolean;
  isInspectingCompletedDuringRun: boolean;
  workflowMode: WorkflowMode;
  activeSlot: WorkspaceSlotKey;
  activeRunningSlot: WorkspaceSlotKey | null;
  activeTab: WorkspaceTab;
  splitMode: SplitMode;
  statusMessage: string | null;
  progress: RunProgress | null;
  /** The pane below shows the progress in full, so this bar keeps to one line. */
  isProgressShownBelow: boolean;
  currentDoc: DocumentSlotState;
  /** The documents to switch between: none when there is only one. */
  documents: DocumentTab[];
  /** The documents that are written and have no PDF. */
  uncompiledSlots: WorkspaceSlotKey[];
  readyBatchSlots: WorkspaceSlotKey[];
  needsFixBatchSlots: WorkspaceSlotKey[];
  batchFixLabel: string;
  hasAnyCategoryOutput: boolean;
  hasLatexOutput: boolean;
  anySlotHasLatex: boolean;
  onSelectDocument: (key: string) => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onChangeSplitMode: (mode: SplitMode) => void;
  onFollowLive: () => void;
  onCancel: () => void;
  onCompile: () => void;
  onCompileAll: (slots: WorkspaceSlotKey[]) => void;
  onFixBatchWithAi: (slots: WorkspaceSlotKey[]) => void;
  onExportLocalPdfs: (slots: WorkspaceSlotKey[]) => void;
  onSaveBatch: (slots: WorkspaceSlotKey[]) => void;
  onSaveActive: () => void;
}

/**
 * The bar above a document: what is shown (the document, its stage, the
 * layout) and, once it is written, what can be done with it.
 */
export function WorkspaceToolbar({
  isBusy,
  isProcessingAttachments,
  isInspectingCompletedDuringRun,
  workflowMode,
  activeSlot,
  activeRunningSlot,
  activeTab,
  splitMode,
  statusMessage,
  progress,
  isProgressShownBelow,
  currentDoc,
  documents,
  uncompiledSlots,
  readyBatchSlots,
  needsFixBatchSlots,
  batchFixLabel,
  hasAnyCategoryOutput,
  hasLatexOutput,
  anySlotHasLatex,
  onSelectDocument,
  onSelectTab,
  onChangeSplitMode,
  onFollowLive,
  onCancel,
  onCompile,
  onCompileAll,
  onFixBatchWithAi,
  onExportLocalPdfs,
  onSaveBatch,
  onSaveActive,
}: WorkspaceToolbarProps) {
  const switcher = documents.length > 1 && (
    <DocumentSwitcher documents={documents} activeKey={activeSlot} onSelect={onSelectDocument} />
  );
  // With several documents open, each action names the one it acts on.
  const activeName = documents.length > 1 ? ` ${getSlotDisplayLabel(activeSlot)}` : '';
  const showLayout = activeTab === 'latex' && hasLatexOutput;
  const isBatch = workflowMode === 'baseline';

  if (isBusy) {
    return (
      <div
        data-testid="workspace-processing-bar"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-panel px-3 py-2 sm:px-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          {switcher}
          {isInspectingCompletedDuringRun && hasLatexOutput && (
            <StageTabToggle activeTab={activeTab} showLatexTab onSelectTab={onSelectTab} />
          )}
          {isInspectingCompletedDuringRun && showLayout && (
            <SplitModeToggle splitMode={splitMode} onChangeSplitMode={onChangeSplitMode} />
          )}
          <span
            role="status"
            className="inline-flex min-w-0 cursor-text select-text items-start gap-2 text-xs text-text-primary"
          >
            <Loader2
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-accent"
            />
            <span className="min-w-0">
              {progress && <span className="text-text-secondary">{stepLabel(progress)}: </span>}
              <span className="font-medium">{statusMessage ?? 'Working...'}</span>
              {progress?.detail && (
                <span className={isProgressShownBelow ? 'sr-only' : 'block text-text-secondary'}>
                  {' '}
                  {progress.detail}
                </span>
              )}
            </span>
          </span>
          {isInspectingCompletedDuringRun && (
            <span
              data-testid="readonly-inspection-badge"
              title="Finished documents can be read, not changed, while the others are written."
              className="inline-flex cursor-text select-text items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-success"
            >
              Read-only ({getSlotDisplayLabel(activeSlot)})
            </span>
          )}
          {isInspectingCompletedDuringRun &&
            activeRunningSlot &&
            activeRunningSlot !== activeSlot && (
              <button
                type="button"
                onClick={onFollowLive}
                className="inline-flex cursor-pointer select-none items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:border-accent/50 hover:text-text-primary"
              >
                Follow live ({getSlotDisplayLabel(activeRunningSlot)})
              </button>
            )}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-red-500/20"
        >
          <Square aria-hidden="true" className="h-3 w-3 fill-current" />
          Stop
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col border-b border-border-subtle bg-surface-panel px-3 py-2 sm:px-4">
      {hasAnyCategoryOutput && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {switcher}
            <StageTabToggle
              activeTab={activeTab}
              showLatexTab={hasLatexOutput || anySlotHasLatex}
              onSelectTab={onSelectTab}
            />
            {showLayout && (
              <SplitModeToggle splitMode={splitMode} onChangeSplitMode={onChangeSplitMode} />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showLayout && (
              <>
                <button
                  type="button"
                  disabled={!currentDoc.latexCode.trim()}
                  onClick={onCompile}
                  className={SECONDARY_BUTTON}
                >
                  <Hammer aria-hidden="true" className="h-3.5 w-3.5" />
                  Recompile{uncompiledSlots.length > 1 && activeName}
                </button>

                {uncompiledSlots.length > 1 && (
                  <button
                    type="button"
                    title="Build the PDF of every document that has none, without an AI model"
                    onClick={() => onCompileAll(uncompiledSlots)}
                    className={SECONDARY_BUTTON}
                  >
                    <Hammer aria-hidden="true" className="h-3.5 w-3.5" />
                    {isBatch ? `Recompile All (${uncompiledSlots.length})` : 'Recompile Both'}
                  </button>
                )}

                {needsFixBatchSlots.length > 1 && (
                  <button
                    type="button"
                    data-testid="batch-fix-ai-toolbar-button"
                    onClick={() => onFixBatchWithAi(needsFixBatchSlots)}
                    className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-warning transition-colors enabled:hover:bg-amber-500/20"
                  >
                    <Wrench aria-hidden="true" className="h-3.5 w-3.5" />
                    {batchFixLabel}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!currentDoc.compileResult?.artifact_id}
                  title="Save the open PDF to a folder on this computer"
                  onClick={() => onExportLocalPdfs([activeSlot])}
                  className={SECONDARY_BUTTON}
                >
                  <Download aria-hidden="true" className="h-3.5 w-3.5" />
                  Export{activeName} PDF
                </button>

                {readyBatchSlots.length > 1 && (
                  <button
                    type="button"
                    title="Save every compiled PDF to one folder on this computer"
                    onClick={() => onExportLocalPdfs(readyBatchSlots)}
                    className={SECONDARY_BUTTON}
                  >
                    <FolderDown aria-hidden="true" className="h-3.5 w-3.5" />
                    {isBatch ? `Export All PDFs (${readyBatchSlots.length})` : 'Export Both PDFs'}
                  </button>
                )}

                {readyBatchSlots.length > 1 && (
                  <button
                    type="button"
                    title="Save every compiled document to Saved Documents and publish it online"
                    onClick={() => onSaveBatch(readyBatchSlots)}
                    className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors enabled:hover:bg-accent/20"
                  >
                    <Save aria-hidden="true" className="h-3.5 w-3.5" />
                    {isBatch
                      ? `Save & Publish All (${readyBatchSlots.length})`
                      : 'Save & Publish Both'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!currentDoc.compileResult?.artifact_id}
                  title="Save the open document to Saved Documents and publish it online"
                  onClick={onSaveActive}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Save aria-hidden="true" className="h-3.5 w-3.5" />
                  Save &amp; Publish{activeName}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Always mounted and never hidden, so a screen reader hears each message. */}
      <p
        role="status"
        className={`flex items-center gap-1.5 text-xs text-text-secondary ${
          hasAnyCategoryOutput ? '[&:not(:empty)]:mt-1.5' : ''
        } ${
          isProcessingAttachments ? 'cursor-progress' : 'cursor-text select-text'
        }`}
      >
        {isProcessingAttachments && statusMessage && (
          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-accent" />
        )}
        {statusMessage}
      </p>
    </div>
  );
}
