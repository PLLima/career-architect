import {
  AlertCircle,
  CheckCircle2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType2,
  ImageIcon,
  Loader2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { formatByteSize } from '../utils/byteSize';
import { getFileExtension, type AttachmentCategory } from '../utils/localAttachments';

/** Lifecycle of an attachment in a processing queue. */
export type AttachmentStatus = 'queued' | 'processing' | 'ready' | 'done' | 'error';

export interface AttachmentChipItem {
  id: string;
  name: string;
  category: AttachmentCategory;
  status: AttachmentStatus;
  size?: number;
  /** Thumbnail source for images (data or object URL). */
  previewUrl?: string;
  /** Error message (status `error`) or result summary (status `done`). */
  detail?: string;
  /** Hide the remove button (e.g. while a request for it is in flight). */
  removable?: boolean;
}

interface AttachmentChipsProps {
  items: AttachmentChipItem[];
  /** Accessible name of the list, e.g. "Attachments". */
  label: string;
  onRemove: (id: string) => void;
  /** Status text while an item is being processed, e.g. "Extracting…". */
  processingLabel?: string;
}

const CATEGORY_STYLES: Record<
  Exclude<AttachmentCategory, 'image'>,
  { icon: LucideIcon; tile: string; badge: string }
> = {
  pdf: { icon: FileText, tile: 'bg-red-500/15 text-red-600 dark:text-red-400', badge: 'PDF' },
  markdown: {
    icon: FileType2,
    tile: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
    badge: 'MD',
  },
  code: {
    icon: FileCode2,
    tile: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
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
    case 'queued':
      return 'Queued';
    case 'processing':
      return processingLabel;
    case 'error':
      return item.detail || 'Failed';
    case 'done':
      return item.detail || 'Added';
    default:
      return [badgeFor(item), item.size ? formatByteSize(item.size) : '']
        .filter(Boolean)
        .join(' • ');
  }
}

function RemoveButton({ item, onRemove }: { item: AttachmentChipItem; onRemove: (id: string) => void }) {
  const verb = item.status === 'done' || item.status === 'error' ? 'Dismiss' : 'Remove';
  return (
    <button
      type="button"
      aria-label={`${verb} ${item.name}`}
      title={`${verb} ${item.name}`}
      onClick={() => onRemove(item.id)}
      className="absolute -top-1.5 -right-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full border border-border-subtle bg-surface-panel text-text-muted shadow-xs transition hover:border-red-500/50 hover:text-red-500"
    >
      <X className="h-3 w-3" />
    </button>
  );
}

function StatusIcon({ status }: { status: AttachmentStatus }) {
  if (status === 'processing') {
    return <Loader2 aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin" />;
  }
  if (status === 'error') {
    return <AlertCircle aria-hidden="true" className="h-3 w-3 shrink-0 text-red-500" />;
  }
  if (status === 'done') {
    return <CheckCircle2 aria-hidden="true" className="h-3 w-3 shrink-0 text-emerald-500" />;
  }
  return null;
}

/**
 * AI-chat-style attachment previews: image thumbnails, and icon + name cards
 * for PDFs, Markdown, code and text, each showing its queue status.
 */
export function AttachmentChips({
  items,
  label,
  onRemove,
  processingLabel = 'Processing…',
}: AttachmentChipsProps) {
  if (items.length === 0) {
    return null;
  }
  return (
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
                <img
                  src={item.previewUrl}
                  alt={item.name}
                  className="h-full w-full rounded-xl object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-text-muted">
                  <ImageIcon aria-hidden="true" className="h-5 w-5" />
                  <span className="sr-only">{item.name}</span>
                </span>
              )}
              {item.status !== 'ready' && (
                <span
                  className={`absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 truncate rounded-b-xl px-1 py-0.5 text-[9px] font-medium text-white ${
                    failed ? 'bg-red-600/85' : 'bg-black/60'
                  }`}
                >
                  <StatusIcon status={item.status} />
                  <span className="truncate">{failed ? 'Failed' : status}</span>
                </span>
              )}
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
                  failed ? 'text-red-600 dark:text-red-400' : 'text-text-muted'
                }`}
              >
                <StatusIcon status={item.status} />
                <span className="truncate">{status}</span>
              </span>
            </span>
            {item.removable !== false && <RemoveButton item={item} onRemove={onRemove} />}
          </li>
        );
      })}
    </ul>
  );
}
