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
import { handleTabListKeys } from '../utils/tabListKeys';
import {
  type DocumentSlotState,
  type SplitMode,
  type WorkspaceSlotKey,
  type WorkspaceTab,
  getSlotDisplayLabel,
} from '../utils/workspaceState';

const SPLIT_LAYOUT_OPTIONS = [
  { id: 'editor', icon: Code2, label: 'Editor only' },
  { id: 'split', icon: Columns2, label: 'Split view' },
  { id: 'preview', icon: Eye, label: 'Preview only' },
] as const;

interface StageTabToggleProps {
  activeTab: WorkspaceTab;
  showLatexTab: boolean;
  compact?: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
}

function StageTabToggle({
  activeTab,
  showLatexTab,
  compact = false,
  onSelectTab,
}: StageTabToggleProps) {
  const padClass = compact ? 'gap-1 px-2.5 py-1 text-[11px]' : 'gap-1.5 px-3 py-1.5 text-xs';
  const iconClass = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const wrapPad = compact ? 'p-0.5' : 'p-1';

  return (
    <div
      role="group"
      aria-label="Document stage"
      className={`flex items-center gap-1 rounded-lg bg-surface-elevated ${wrapPad}`}
    >
      <button
        type="button"
        aria-pressed={activeTab === 'blueprint'}
        onClick={() => onSelectTab('blueprint')}
        className={`inline-flex select-none items-center rounded-md font-medium transition-colors ${padClass} ${
          activeTab === 'blueprint'
            ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
            : 'cursor-pointer text-text-muted hover:text-text-primary'
        }`}
      >
        <FileText className={iconClass} />
        1. Reasoner Blueprint
      </button>
      {showLatexTab && (
        <button
          type="button"
          aria-pressed={activeTab === 'latex'}
          onClick={() => onSelectTab('latex')}
          className={`inline-flex select-none items-center rounded-md font-medium transition-colors ${padClass} ${
            activeTab === 'latex'
              ? 'cursor-default bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
              : 'cursor-pointer text-text-muted hover:text-text-primary'
          }`}
        >
          <Code2 className={iconClass} />
          2. LaTeX &amp; Preview
        </button>
      )}
    </div>
  );
}

interface SplitModeToggleProps {
  splitMode: SplitMode;
  compact?: boolean;
  onChangeSplitMode: (mode: SplitMode) => void;
}

function SplitModeToggle({
  splitMode,
  compact = false,
  onChangeSplitMode,
}: SplitModeToggleProps) {
  const sizeClass = compact ? 'h-6 w-6' : 'h-7 w-7 cursor-pointer';
  return (
    <div
      role="group"
      aria-label="Workspace layout mode"
      className="flex items-center gap-0.5 rounded-lg bg-surface-elevated p-0.5"
    >
      {SPLIT_LAYOUT_OPTIONS.map(({ id, icon: Icon, label }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={splitMode === id}
          onClick={() => onChangeSplitMode(id)}
          className={`inline-flex items-center justify-center rounded-md transition-colors ${sizeClass} ${
            splitMode === id
              ? compact
                ? 'cursor-default bg-surface-panel text-text-primary shadow-xs'
                : 'bg-surface-panel text-text-primary shadow-xs'
              : compact
                ? 'cursor-pointer text-text-muted hover:text-text-primary'
                : 'text-text-muted hover:text-text-primary'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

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
  docs: Record<WorkspaceSlotKey, DocumentSlotState>;
  currentDoc: DocumentSlotState;
  switcherSlots: WorkspaceSlotKey[];
  readyBatchSlots: WorkspaceSlotKey[];
  needsFixBatchSlots: WorkspaceSlotKey[];
  batchFixLabel: string;
  hasAnyCategoryOutput: boolean;
  hasLatexOutput: boolean;
  anySlotHasLatex: boolean;
  onSelectSlot: (slot: WorkspaceSlotKey) => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onChangeSplitMode: (mode: SplitMode) => void;
  onFollowLive: () => void;
  onCancel: () => void;
  onCompile: () => void;
  onFixBatchWithAi: (slots: WorkspaceSlotKey[]) => void;
  onExportLocalPdfs: (slots: WorkspaceSlotKey[]) => void;
  onSaveBatch: (slots: WorkspaceSlotKey[]) => void;
  onSaveActive: () => void;
}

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
  docs,
  currentDoc,
  switcherSlots,
  readyBatchSlots,
  needsFixBatchSlots,
  batchFixLabel,
  hasAnyCategoryOutput,
  hasLatexOutput,
  anySlotHasLatex,
  onSelectSlot,
  onSelectTab,
  onChangeSplitMode,
  onFollowLive,
  onCancel,
  onCompile,
  onFixBatchWithAi,
  onExportLocalPdfs,
  onSaveBatch,
  onSaveActive,
}: WorkspaceToolbarProps) {
  return (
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
                  className="inline-flex cursor-text select-text items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-success"
                >
                  Read-only ({getSlotDisplayLabel(activeSlot)})
                </span>

                {hasLatexOutput && (
                  <StageTabToggle
                    activeTab={activeTab}
                    showLatexTab
                    compact
                    onSelectTab={onSelectTab}
                  />
                )}

                {activeTab === 'latex' && hasLatexOutput && (
                  <SplitModeToggle
                    splitMode={splitMode}
                    compact
                    onChangeSplitMode={onChangeSplitMode}
                  />
                )}

                {activeRunningSlot && activeRunningSlot !== activeSlot && (
                  <button
                    type="button"
                    onClick={onFollowLive}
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
            onClick={onCancel}
            className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-red-500/20"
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
                onKeyDown={handleTabListKeys}
                className="flex items-center gap-1 rounded-lg bg-surface-elevated p-1"
              >
                {switcherSlots.map((slotKey) => {
                  const comp = docs[slotKey].compileResult;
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
                      tabIndex={activeSlot === slotKey ? 0 : -1}
                      onClick={() => onSelectSlot(slotKey)}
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
                                ? 'bg-emerald-500/15 text-success'
                                : 'bg-amber-500/20 text-warning'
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
              <StageTabToggle
                activeTab={activeTab}
                showLatexTab={hasLatexOutput || anySlotHasLatex}
                onSelectTab={onSelectTab}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusMessage && (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 text-xs text-text-secondary ${
                  isProcessingAttachments
                    ? 'cursor-progress'
                    : 'cursor-text select-text'
                }`}
              >
                {isProcessingAttachments && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                )}
                {statusMessage}
              </span>
            )}

            {activeTab === 'latex' && hasLatexOutput && (
              <>
                <SplitModeToggle
                  splitMode={splitMode}
                  onChangeSplitMode={onChangeSplitMode}
                />

                <button
                  type="button"
                  disabled={!currentDoc.latexCode.trim()}
                  onClick={onCompile}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Hammer className="h-3.5 w-3.5" />
                  Recompile
                </button>

                {needsFixBatchSlots.length > 1 && (
                  <button
                    type="button"
                    data-testid="batch-fix-ai-toolbar-button"
                    onClick={() => onFixBatchWithAi(needsFixBatchSlots)}
                    className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-warning transition-colors enabled:hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    {batchFixLabel}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!currentDoc.compileResult?.artifact_id}
                  title="Export the active PDF to a local folder"
                  onClick={() => onExportLocalPdfs([activeSlot])}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export PDF
                </button>

                {readyBatchSlots.length > 1 && (
                  <button
                    type="button"
                    title="Export all compiled PDFs in this batch to one local folder"
                    onClick={() => onExportLocalPdfs(readyBatchSlots)}
                    className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <FolderDown className="h-3.5 w-3.5" />
                    {workflowMode === 'baseline'
                      ? `Export All PDFs (${readyBatchSlots.length})`
                      : 'Export Both PDFs'}
                  </button>
                )}

                {readyBatchSlots.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onSaveBatch(readyBatchSlots)}
                    className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors enabled:hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {workflowMode === 'baseline'
                      ? `Save All (${readyBatchSlots.length})`
                      : 'Save Both'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!currentDoc.compileResult?.artifact_id}
                  onClick={onSaveActive}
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
  );
}
