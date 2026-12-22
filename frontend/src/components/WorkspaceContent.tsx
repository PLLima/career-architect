import { ArrowRight, Code2, FileText, Loader2 } from 'lucide-react';
import type { DocumentType, LanguageCode } from '../api/types';
import type { WorkflowMode } from '../utils/formValidation';
import {
  type DocumentSlotState,
  type SplitMode,
  type WorkspaceSlotKey,
  type WorkspaceTab,
  getSlotDisplayLabel,
  isBaselineSlot,
} from '../utils/workspaceState';
import { commandKey } from '../utils/platform';
import { BlueprintViewer } from './BlueprintViewer';
import { DiagnosticsDrawer } from './DiagnosticsDrawer';
import { LatexEditor } from './LatexEditor';
import { PdfPreview } from './PdfPreview';

export interface WorkspaceContentProps {
  activeTab: WorkspaceTab;
  activeSlot: WorkspaceSlotKey;
  activeDocType: DocumentType;
  activeSlotLanguage: LanguageCode;
  workflowMode: WorkflowMode;
  splitMode: SplitMode;
  isDark: boolean;
  isBusy: boolean;
  isSinglePageStrategy: boolean;
  hasBlueprintOutput: boolean;
  hasLatexOutput: boolean;
  statusMessage: string | null;
  categoryEmptyCopy: { title: string; description: string };
  currentDoc: DocumentSlotState;
  pdfPreviewUrl: string | null;
  readyBlueprintSlots: WorkspaceSlotKey[];
  needsFixBatchSlots: WorkspaceSlotKey[];
  batchFixLabel: string;
  onChangeBlueprint: (value: string) => void;
  onChangeLatex: (value: string) => void;
  onChangeFixFeedback: (value: string) => void;
  onJumpToLine: (line: number) => void;
  onCompileShortcut: () => void;
  onGenerateLatexSingle: () => void;
  onGenerateLatexAll: (slots: WorkspaceSlotKey[]) => void;
  onRunFix: () => void;
  onRunBatchFix: (slots: WorkspaceSlotKey[]) => void;
}

export function WorkspaceContent({
  activeTab,
  activeSlot,
  activeDocType,
  activeSlotLanguage,
  workflowMode,
  splitMode,
  isDark,
  isBusy,
  isSinglePageStrategy,
  hasBlueprintOutput,
  hasLatexOutput,
  statusMessage,
  categoryEmptyCopy,
  currentDoc,
  pdfPreviewUrl,
  readyBlueprintSlots,
  needsFixBatchSlots,
  batchFixLabel,
  onChangeBlueprint,
  onChangeLatex,
  onChangeFixFeedback,
  onJumpToLine,
  onCompileShortcut,
  onGenerateLatexSingle,
  onGenerateLatexAll,
  onRunFix,
  onRunBatchFix,
}: WorkspaceContentProps) {
  if (activeTab === 'blueprint') {
    if (hasBlueprintOutput) {
      return (
        <div className="flex min-h-80 flex-1 flex-col gap-3 overflow-auto p-3 sm:p-4">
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
                    <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.2 text-[10px] font-bold tracking-wide text-success">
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
                      onClick={onGenerateLatexSingle}
                      className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-2 text-xs font-medium text-text-primary transition-colors enabled:hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Generate LaTeX ({getSlotDisplayLabel(activeSlot)})
                    </button>
                    <button
                      type="button"
                      onClick={() => onGenerateLatexAll(readyBlueprintSlots)}
                      className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {workflowMode === 'baseline'
                        ? `Generate LaTeX for All (${readyBlueprintSlots.length})`
                        : 'Generate LaTeX for Both'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onGenerateLatexSingle}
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
            onChange={onChangeBlueprint}
          />
        </div>
      );
    }

    if (isBusy) {
      return (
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
      );
    }

    return (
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
    );
  }

  if (isBusy && !hasLatexOutput) {
    return (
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
    );
  }

  if (!hasLatexOutput) {
    return (
      <div
        data-testid="latex-empty-state"
        className="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-text-muted"
      >
        <Code2 className="h-9 w-9 opacity-35" />
        <p className="cursor-text select-text text-sm font-medium text-text-secondary">
          No LaTeX generated for {getSlotDisplayLabel(activeSlot)} yet
        </p>
        <p className="max-w-sm cursor-text select-text text-xs leading-relaxed">
          Run the pipeline, or generate LaTeX from an edited blueprint, to
          inspect the source code and compiled PDF preview.
        </p>
      </div>
    );
  }

  // Side by side, the PDF sets the height and the code scrolls within it; one
  // above the other, or alone, the code shows whole.
  const sideBySide = splitMode === 'split';
  return (
    // The panes share the height there is, but never less than they need to be
    // read: in a small window the workspace scrolls instead.
    <div className="flex flex-1 flex-col">
      <div
        className={`grid flex-1 auto-rows-[minmax(20rem,1fr)] gap-3 p-3 ${
          splitMode === 'split'
            ? 'grid-cols-1 xl:grid-cols-2'
            : 'grid-cols-1'
        }`}
      >
        {splitMode !== 'preview' && (
          <div className="relative min-h-0">
            <div
              data-testid="latex-pane"
              className={`flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel ${
                sideBySide ? 'xl:absolute xl:inset-0' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-border-subtle px-3 py-2">
                <span className="cursor-text select-text text-xs font-semibold text-text-primary">
                  LaTeX Source: {getSlotDisplayLabel(activeSlot)}
                  {isBaselineSlot(activeSlot) ? '' : ` (${activeSlotLanguage.toUpperCase()})`}
                </span>
                <span className="cursor-text select-text text-[11px] text-text-muted">
                  {isBusy
                    ? 'Read-only during active run'
                    : `${commandKey()}+Enter to recompile`}
                </span>
              </div>
              <div className="min-h-0 flex-1">
                <LatexEditor
                  value={currentDoc.latexCode}
                  onChange={onChangeLatex}
                  diagnostics={currentDoc.compileResult?.diagnostics ?? []}
                  isDark={isDark}
                  readOnly={isBusy}
                  focusRequest={currentDoc.focusRequest}
                  onCompileShortcut={onCompileShortcut}
                />
              </div>
            </div>
          </div>
        )}

        {splitMode !== 'editor' && (
          <PdfPreview
            pdfUrl={pdfPreviewUrl}
            pageCount={currentDoc.compileResult?.page_count ?? null}
            pageOverflow={Boolean(currentDoc.compileResult?.page_overflow)}
            isSinglePageStrategy={isSinglePageStrategy}
            maxPages={currentDoc.compileResult?.max_pages}
            compileSuccess={
              currentDoc.compileResult ? currentDoc.compileResult.success : null
            }
            pagedBeside={sideBySide}
          />
        )}
      </div>

      <DiagnosticsDrawer
        compileResult={currentDoc.compileResult}
        fixFeedback={currentDoc.fixFeedback}
        onChangeFixFeedback={onChangeFixFeedback}
        onRunFix={onRunFix}
        batchFixCount={needsFixBatchSlots.length}
        batchFixLabel={batchFixLabel}
        onRunBatchFix={() => onRunBatchFix(needsFixBatchSlots)}
        onJumpToLine={onJumpToLine}
        isBusy={isBusy}
        hasLatex={Boolean(currentDoc.latexCode.trim())}
      />
    </div>
  );
}
