import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { countOf } from '../utils/countOf';
import { handleTabListKeys } from '../utils/tabListKeys';
import type { ProcessItemStatus } from '../utils/workspaceState';

/** One document of a run, as its tab shows it. */
export interface DocumentTab {
  key: string;
  label: string;
  status: ProcessItemStatus;
  /** Only its blueprint was written before the run ended. */
  isPlanned?: boolean;
  /** Pages of the compiled PDF, or null before it compiles. */
  pageCount: number | null;
  /** Longer than the strategy allows. */
  pageOverflow: boolean;
  /** The last compilation failed. */
  compileFailed: boolean;
}

interface DocumentSwitcherProps {
  documents: readonly DocumentTab[];
  activeKey: string;
  onSelect: (key: string) => void;
}

const STATUS_TEXT: Record<ProcessItemStatus, string> = {
  idle: 'waiting',
  queued: 'waiting',
  running: 'in progress',
  ready: 'ready',
  error: 'failed',
};

function StatusIcon({ status }: { status: ProcessItemStatus }) {
  const className = 'h-3.5 w-3.5 shrink-0';
  switch (status) {
    case 'ready':
      return <CheckCircle2 aria-hidden="true" className={className} />;
    case 'running':
      return <Loader2 aria-hidden="true" className={`${className} animate-spin`} />;
    case 'error':
      return <XCircle aria-hidden="true" className={className} />;
    default:
      return <Clock aria-hidden="true" className={className} />;
  }
}

const BADGE_CLASSES = {
  plain: 'bg-surface-elevated text-text-muted',
  warning: 'bg-amber-500/20 text-warning',
  error: 'bg-red-500/15 text-danger',
};

/** The page count, or what keeps a document from having one, shown and spoken. */
function badgeOf(
  document: DocumentTab,
): { text: string; spoken: string; tone: 'plain' | 'warning' | 'error' } | null {
  if (document.compileFailed) {
    return { text: 'Errors', spoken: 'compilation errors', tone: 'error' };
  }
  if (document.pageCount === null) {
    return null;
  }
  const pages = countOf(document.pageCount, 'page');
  return document.pageOverflow
    ? { text: pages, spoken: `${pages}, over the page limit`, tone: 'warning' }
    : { text: pages, spoken: pages, tone: 'plain' };
}

/**
 * The documents of a run (each language, or the resume and its cover letter)
 * as tabs: each says whether it is ready and how many pages it has. A document
 * still being written cannot be opened yet.
 */
export function DocumentSwitcher({ documents, activeKey, onSelect }: DocumentSwitcherProps) {
  return (
    <div
      role="tablist"
      aria-label="Documents"
      onKeyDown={handleTabListKeys}
      className="inline-flex flex-wrap rounded-xl border border-border-subtle bg-surface-panel p-1"
    >
      {documents.map((document) => {
        const selected = document.key === activeKey;
        const ready =
          document.status === 'ready' || document.status === 'error' || document.isPlanned;
        const status = document.isPlanned ? 'only planned' : STATUS_TEXT[document.status];
        const badge = badgeOf(document);
        return (
          <button
            key={document.key}
            type="button"
            role="tab"
            data-testid={`document-tab-${document.key}`}
            aria-label={[document.label, status, badge?.spoken]
              .filter(Boolean)
              .join(', ')}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            // The open tab stays enabled, so Tab can always reach the list.
            disabled={!ready && !selected}
            title={ready ? undefined : 'Still being written'}
            onClick={() => onSelect(document.key)}
            className={`inline-flex select-none items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              selected
                ? 'cursor-default bg-accent text-white shadow-xs'
                : ready
                  ? 'cursor-pointer text-text-secondary hover:text-text-primary'
                  : 'cursor-not-allowed text-text-muted'
            }`}
          >
            <StatusIcon status={document.status} />
            {document.label}
            {badge && (
              <span
                className={`rounded-full px-1.5 text-[10px] font-semibold ${
                  selected
                    ? 'bg-white/20 text-white'
                    : BADGE_CLASSES[badge.tone]
                }`}
              >
                {badge.text}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
