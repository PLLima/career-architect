import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import type { CompileResponse } from '../api/types';
import { countOf } from '../utils/countOf';

interface DiagnosticsDrawerProps {
  compileResult: CompileResponse | null;
  fixFeedback: string;
  onChangeFixFeedback: (value: string) => void;
  onRunFix: () => void;
  batchFixCount?: number;
  batchFixLabel?: string;
  onRunBatchFix?: () => void;
  onJumpToLine: (line: number) => void;
  isBusy: boolean;
  hasLatex: boolean;
}

export function DiagnosticsDrawer({
  compileResult,
  fixFeedback,
  onChangeFixFeedback,
  onRunFix,
  batchFixCount = 0,
  batchFixLabel,
  onRunBatchFix,
  onJumpToLine,
  isBusy,
  hasLatex,
}: DiagnosticsDrawerProps) {
  const [expanded, setExpanded] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'diagnostics' | 'log'>('diagnostics');

  const errorCount = compileResult?.diagnostics.length ?? 0;
  const hasOverflow = Boolean(compileResult?.page_overflow);
  const maxPages = compileResult?.max_pages ?? 1;
  const autoRepairAttempts = compileResult?.auto_repair_attempts ?? 0;
  const leftOut = compileResult?.left_out ?? '';

  return (
    <section className="min-w-0 shrink-0 border-t border-border-subtle bg-surface-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex cursor-pointer select-none items-center gap-1.5 text-xs font-semibold text-text-primary hover:text-accent"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
            <span>Compiler &amp; AI Repair</span>
          </button>

          <span
            className={`cursor-text select-text rounded-full px-2 py-0.5 text-[11px] font-medium ${
              errorCount > 0 || hasOverflow
                ? 'bg-red-500/15 text-danger'
                : 'bg-surface-elevated text-text-muted'
            }`}
          >
            {countOf(errorCount, 'error')}
            {hasOverflow ? ` • ${maxPages}-page overflow` : ''}
          </span>

          {autoRepairAttempts > 0 && errorCount === 0 && !hasOverflow && (
            <span
              data-testid="auto-repaired-badge"
              className="cursor-text select-text rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-success"
            >
              Auto-repaired ({countOf(autoRepairAttempts, 'pass', 'passes')})
            </span>
          )}

          {expanded && (
            <div
              role="group"
              aria-label="Compiler details"
              className="ml-2 flex items-center gap-1 rounded-md bg-surface-elevated p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={drawerTab === 'diagnostics'}
                onClick={() => setDrawerTab('diagnostics')}
                className={`inline-flex cursor-pointer select-none items-center gap-1 rounded px-2 py-0.5 font-medium ${
                  drawerTab === 'diagnostics'
                    ? 'bg-surface-panel text-text-primary shadow-xs'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <AlertCircle className="h-3 w-3" />
                Diagnostics
              </button>
              <button
                type="button"
                aria-pressed={drawerTab === 'log'}
                onClick={() => setDrawerTab('log')}
                className={`inline-flex cursor-pointer select-none items-center gap-1 rounded px-2 py-0.5 font-medium ${
                  drawerTab === 'log'
                    ? 'bg-surface-panel text-text-primary shadow-xs'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <Terminal className="h-3 w-3" />
                Raw pdflatex Log
              </button>
            </div>
          )}
        </div>
      </div>

      {leftOut && (
        <p
          data-testid="left-out-notice"
          className="cursor-text select-text break-words border-t border-border-subtle px-4 py-2 text-xs text-text-secondary"
        >
          {leftOut}
        </p>
      )}

      {expanded && (
        <div className="grid gap-3 border-t border-border-subtle px-4 py-3 lg:grid-cols-2">
          <div className="max-h-36 overflow-auto rounded-lg border border-border-subtle bg-surface-base p-2">
            {drawerTab === 'diagnostics' ? (
              errorCount === 0 && !hasOverflow ? (
                <p className="cursor-text select-text p-1 text-xs text-text-muted">
                  No compilation diagnostics. Compile errors and page overflows are
                  repaired automatically during generation; describe any other change you
                  want in the instructions box.
                </p>
              ) : (
                <ul className="space-y-1">
                  {hasOverflow && compileResult?.page_count !== null && (
                    <li className="cursor-text select-text rounded-md bg-red-500/10 px-2.5 py-1.5 text-xs text-danger">
                      Page overflow: compiled {compileResult?.page_count} pages for a strict{' '}
                      {maxPages}-page strategy.
                    </li>
                  )}
                  {compileResult?.diagnostics.map((diag, idx) => (
                    <li key={`${diag.line ?? 'none'}-${idx}`}>
                      <button
                        type="button"
                        disabled={diag.line === null}
                        title={
                          diag.line !== null
                            ? `Jump to line ${diag.line}`
                            : undefined
                        }
                        onClick={() => {
                          if (diag.line !== null) {
                            onJumpToLine(diag.line);
                          }
                        }}
                        className={`flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-danger transition-colors ${
                          diag.line !== null
                            ? 'cursor-pointer hover:bg-red-500/10'
                            : 'cursor-text select-text disabled:cursor-text'
                        }`}
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          {diag.line !== null && (
                            <strong className="mr-1.5 font-mono text-danger">
                              L{diag.line}
                            </strong>
                          )}
                          {diag.message}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <pre
                role="region"
                aria-label="Raw pdflatex log"
                tabIndex={0}
                className="cursor-text select-text whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-text-secondary"
              >
                {compileResult?.log_output || 'No pdflatex output captured yet.'}
              </pre>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <textarea
              aria-label="AI repair instructions"
              rows={3}
              disabled={isBusy}
              value={fixFeedback}
              onChange={(e) => onChangeFixFeedback(e.target.value)}
              placeholder="Describe LaTeX fixes, spacing trims, or content edits for the Coder to apply..."
              className="flex-1 cursor-text resize-none rounded-lg border border-border-subtle bg-surface-elevated p-2.5 font-sans text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {batchFixCount > 1 && onRunBatchFix && (
                <button
                  type="button"
                  data-testid="batch-fix-ai-drawer-button"
                  disabled={isBusy}
                  onClick={onRunBatchFix}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors enabled:hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {batchFixLabel ?? `Fix All with AI (${batchFixCount})`}
                </button>
              )}
              <button
                type="button"
                disabled={isBusy || !hasLatex || !fixFeedback.trim()}
                onClick={onRunFix}
                className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Wrench className="h-3.5 w-3.5" />
                Fix with AI &amp; Recompile
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
