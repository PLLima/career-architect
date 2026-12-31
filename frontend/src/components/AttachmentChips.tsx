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
import { deleteHoverClass, iconButtonClass } from './ui/dialogButtons';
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
  { icon: LucideIcon; badge: string }
> = {
  pdf: { icon: FileText, badge: 'PDF' },
  markdown: { icon: FileType2, badge: 'MD' },
  code: { icon: FileCode2, badge: 'CODE' },
  text: { icon: FileText, badge: 'TXT' },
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

/** For the corner of a picture, which has no room next to it: smaller, but not hard to hit. */
const CORNER_BUTTON_CLASS =
  'absolute -top-1 z-10 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-border-subtle bg-surface-panel text-text-muted shadow-xs transition-colors';

interface ChipButtonProps {
  item: AttachmentChipItem;
  onPress: (id: string) => void;
  /** Stands on the corner of a picture instead of next to the name of a file. */
  onCorner?: boolean;
}

function RemoveButton({ item, onPress, onCorner = false }: ChipButtonProps) {
  const name = `${item.status === 'error' ? 'Dismiss' : 'Remove'} ${item.name}`;
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      onClick={() => onPress(item.id)}
      className={`${onCorner ? `${CORNER_BUTTON_CLASS} -right-1` : iconButtonClass} ${deleteHoverClass}`}
    >
      <X aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  );
}

function RetryButton({ item, onPress, onCorner = false }: ChipButtonProps) {
  const name = `Retry ${item.name}`;
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      onClick={() => onPress(item.id)}
      className={
        onCorner
          ? `${CORNER_BUTTON_CLASS} -left-1 hover:border-accent/50 hover:text-text-primary`
          : iconButtonClass
      }
    >
      <RotateCw aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  );
}

/** Without a color of its own on a picture, where everything on the dark strip is white. */
function StatusIcon({ status, onPicture = false }: { status: AttachmentStatus; onPicture?: boolean }) {
  if (status === 'processing' || status === 'attaching') {
    return <Loader2 aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin" />;
  }
  if (status === 'error') {
    return (
      <AlertCircle
        aria-hidden="true"
        className={`h-3 w-3 shrink-0 ${onPicture ? '' : 'text-danger'}`}
      />
    );
  }
  if (status === 'processed') {
    return (
      <CheckCircle2
        aria-hidden="true"
        className={`h-3 w-3 shrink-0 ${onPicture ? '' : 'text-success'}`}
      />
    );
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
                    <StatusIcon status={item.status} onPicture />
                    <span className="truncate">{failed ? 'Failed' : status}</span>
                  </span>
                )}
                {failed && onRetry && <RetryButton item={item} onPress={onRetry} onCorner />}
                {item.removable !== false && (
                  <RemoveButton item={item} onPress={onRemove} onCorner />
                )}
              </li>
            );
          }
          const Icon = CATEGORY_STYLES[item.category].icon;
          return (
            <li
              key={item.id}
              data-testid={`attachment-chip-${item.id}`}
              data-status={item.status}
              title={`${item.name} — ${status}`}
              className={`flex h-16 w-64 max-w-full items-center gap-2.5 rounded-xl border bg-surface-elevated p-2 ${border}`}
            >
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface-panel text-text-secondary"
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
              {(item.removable !== false || (failed && onRetry)) && (
                <span className="flex shrink-0 gap-1">
                  {failed && onRetry && <RetryButton item={item} onPress={onRetry} />}
                  {item.removable !== false && <RemoveButton item={item} onPress={onRemove} />}
                </span>
              )}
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
          src={enlarged.previewUrl}
          onClose={() => setEnlargedId(null)}
        />
      )}
    </>
  );
}
