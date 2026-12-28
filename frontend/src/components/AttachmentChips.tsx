import {
  AlertCircle,
  CheckCircle2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType2,
  ImageIcon,
  Loader2,
  RotateCw,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import type { AttachmentPhase } from '../hooks/useAttachmentList';
import { formatByteSize } from '../utils/byteSize';
import { getFileExtension, type AttachmentCategory } from '../utils/localAttachments';
import { Lightbox } from './ui/Lightbox';

/** Lifecycle of an attachment: see {@link AttachmentPhase}. */
type AttachmentStatus = AttachmentPhase;

export interface AttachmentChipItem {
  id: string;
  name: string;
  category: AttachmentCategory;
  status: AttachmentStatus;
  size?: number;
  /** Thumbnail source for images (data or object URL). */
  previewUrl?: string;
  /** Error message (status `error`) or result summary (status `processed`). */
  detail?: string;
  /** A sentence about it that needs more room than the chip has. */
  note?: string;
  /** Hide the remove button (e.g. while a request for it is in flight). */
  removable?: boolean;
}

interface AttachmentChipsProps {
  items: AttachmentChipItem[];
  /** Accessible name of the list, e.g. "Attachments". */
  label: string;
  onRemove: (id: string) => void;
  /** Offer "Retry" on failed items. */
  onRetry?: (id: string) => void;
  /** Status text while an item is being processed, e.g. "Extracting…". */
  processingLabel?: string;
}

const CATEGORY_STYLES: Record<
  Exclude<AttachmentCategory, 'image'>,
  { icon: LucideIcon; tile: string; badge: string }
> = {
  pdf: { icon: FileText, tile: 'bg-red-500/15 text-danger', badge: 'PDF' },
  markdown: {
    icon: FileType2,
    tile: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
    badge: 'MD',
  },
  code: {
    icon: FileCode2,
    tile: 'bg-emerald-500/15 text-success',
    badge: 'CODE',
  },
  text: {
    icon: FileText,
    tile: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    badge: 'TXT',
  },
};

function badgeFor(item: AttachmentChipItem): string {
  if (item.category === 'image') {
    return getFileExtension(item.name).toUpperCase() || 'IMAGE';
  }
  if (item.category === 'code' || item.category === 'text') {
    return getFileExtension(item.name).toUpperCase() || CATEGORY_STYLES[item.category].badge;
  }
  return CATEGORY_STYLES[item.category].badge;
}

function statusText(item: AttachmentChipItem, processingLabel: string): string {
  switch (item.status) {
    case 'attaching':
      return 'Attaching…';
    case 'queued':
      return 'Queued';
    case 'processing':
      return processingLabel;
    case 'error':
      return item.detail || 'Failed';
    case 'processed':
      return item.detail || 'Ready';
    default:
      return [badgeFor(item), item.size ? formatByteSize(item.size) : '']
        .filter(Boolean)
        .join(' • ');
  }
}

function RemoveButton({ item, onRemove }: { item: AttachmentChipItem; onRemove: (id: string) => void }) {
  const verb = item.status === 'error' ? 'Dismiss' : 'Remove';
  return (
    <button
      type="button"
      aria-label={`${verb} ${item.name}`}
      title={`${verb} ${item.name}`}
      onClick={() => onRemove(item.id)}
      className="absolute -top-1.5 -right-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border border-border-subtle bg-surface-panel text-text-muted shadow-xs transition hover:border-red-500/50 hover:text-danger"
    >
      <X className="h-3 w-3" />
    </button>
  );
}

function RetryButton({
  item,
  onRetry,
  compact,
}: {
  item: AttachmentChipItem;
  onRetry: (id: string) => void;
  compact: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={`Retry ${item.name}`}
      title={`Retry ${item.name}`}
      onClick={() => onRetry(item.id)}
      className={
        compact
          ? 'absolute -top-1.5 -left-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border border-border-subtle bg-surface-panel text-text-muted shadow-xs transition hover:border-accent hover:text-accent'
          : 'inline-flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-surface-panel px-1.5 py-0.5 text-[10px] font-medium text-text-secondary transition hover:border-accent hover:text-accent'
      }
    >
      <RotateCw className="h-3 w-3" />
      {!compact && 'Retry'}
    </button>
  );
}

function StatusIcon({ status }: { status: AttachmentStatus }) {
  if (status === 'processing' || status === 'attaching') {
    return <Loader2 aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin" />;
  }
  if (status === 'error') {
    return <AlertCircle aria-hidden="true" className="h-3 w-3 shrink-0 text-danger" />;
  }
  if (status === 'processed') {
    return <CheckCircle2 aria-hidden="true" className="h-3 w-3 shrink-0 text-success" />;
  }
  return null;
}

/**
 * AI-chat-style attachment previews: image thumbnails, and icon + name cards
 * for PDFs, Markdown, code and text, each showing its queue status. Clicking
 * a thumbnail enlarges the image.
 */
export function AttachmentChips({
  items,
  label,
  onRemove,
  onRetry,
  processingLabel = 'Processing…',
}: AttachmentChipsProps) {
  const [enlargedId, setEnlargedId] = useState<string | null>(null);
  const enlarged = items.find((item) => item.id === enlargedId && item.previewUrl);
  if (items.length === 0) {
    return null;
  }
  return (
    <>
      <ul aria-label={label} className="flex flex-wrap gap-2.5 pt-1.5">
        {items.map((item) => {
          const status = statusText(item, processingLabel);
          const failed = item.status === 'error';
          const border = failed ? 'border-red-500/60' : 'border-border-subtle';
          if (item.category === 'image') {
            return (
              <li
                key={item.id}
                data-testid={`attachment-chip-${item.id}`}
                data-status={item.status}
                title={`${item.name} — ${status}`}
                className={`relative h-16 w-16 shrink-0 rounded-xl border bg-surface-elevated ${border}`}
              >
                {item.previewUrl ? (
                  <button
                    type="button"
                    aria-label={`Enlarge ${item.name}`}
                    onClick={() => setEnlargedId(item.id)}
                    className="block h-full w-full cursor-zoom-in overflow-hidden rounded-xl"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-full w-full object-cover transition duration-200 hover:scale-105"
                    />
                  </button>
                ) : (
                  <span
                    role="img"
                    aria-label={item.name}
                    className="flex h-full w-full items-center justify-center text-text-muted"
                  >
                    <ImageIcon aria-hidden="true" className="h-5 w-5" />
                  </span>
                )}
                {item.status !== 'attached' && (
                  <span
                    className={`pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 truncate rounded-b-xl px-1 py-0.5 text-[9px] font-medium text-white ${
                      failed ? 'bg-red-600/85' : 'bg-black/60'
                    }`}
                  >
                    <StatusIcon status={item.status} />
                    <span className="truncate">{failed ? 'Failed' : status}</span>
                  </span>
                )}
                {failed && onRetry && <RetryButton item={item} onRetry={onRetry} compact />}
                {item.removable !== false && <RemoveButton item={item} onRemove={onRemove} />}
              </li>
            );
          }
          const style = CATEGORY_STYLES[item.category];
          const Icon = style.icon;
          return (
            <li
              key={item.id}
              data-testid={`attachment-chip-${item.id}`}
              data-status={item.status}
              title={`${item.name} — ${status}`}
              className={`relative flex h-16 w-56 max-w-full items-center gap-2.5 rounded-xl border bg-surface-elevated p-2 pr-3 ${border}`}
            >
              <span
                aria-hidden="true"
                className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg ${style.tile}`}
              >
                {item.name.toLowerCase().endsWith('.csv') ? (
                  <FileSpreadsheet className="h-4.5 w-4.5" />
                ) : (
                  <Icon className="h-4.5 w-4.5" />
                )}
                <span className="mt-0.5 font-mono text-[8px] font-bold leading-none">
                  {badgeFor(item).slice(0, 4)}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block cursor-text select-text truncate text-xs font-medium text-text-primary">
                  {item.name}
                </span>
                <span
                  className={`flex items-center gap-1 text-[10px] ${
                    failed ? 'text-danger' : 'text-text-muted'
                  }`}
                >
                  <StatusIcon status={item.status} />
                  <span className="truncate">{status}</span>
                </span>
              </span>
              {failed && onRetry && <RetryButton item={item} onRetry={onRetry} compact={false} />}
              {item.removable !== false && <RemoveButton item={item} onRemove={onRemove} />}
            </li>
          );
        })}
      </ul>
      {/* It is there from the start, so that a note that is added is read out. */}
      <div role="status" className="space-y-1">
        {items.map(
          ({ id, note }) =>
            note && (
              <p
                key={id}
                className="cursor-text select-text pt-1 text-[11px] leading-4 text-warning wrap-anywhere"
              >
                {note}
              </p>
            ),
        )}
      </div>
      {enlarged?.previewUrl && (
        <Lightbox
          title={enlarged.name}
          pageSrc={() => enlarged.previewUrl ?? ''}
          onClose={() => setEnlargedId(null)}
        />
      )}
    </>
  );
}
