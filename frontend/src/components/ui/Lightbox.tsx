import { ChevronLeft, ChevronRight, ImageOff, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDialog } from '../../hooks/useDialog';
import { PdfTextOverlay } from './PdfTextOverlay';

interface LightboxProps {
  title: string;
  /** Image address of a 1-based page. */
  pageSrc: (page: number) => string;
  /** How many pages there are; single images leave it at 1. */
  pageCount?: number;
  /** The PDF the pages come from: its text and its links are laid over them. */
  pdfUrl?: string;
  onClose: () => void;
}

const BAR_BUTTON =
  'inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-medium text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35';

/**
 * Shows an image, or the pages of a document, over most of the window with
 * the app blurred behind it. Escape or a click outside the image closes it;
 * arrow keys, Page Up/Down, Home and End turn the pages. With `pdfUrl`, the
 * text of each page can be selected and copied, and its links open.
 */
export function Lightbox({ title, pageSrc, pageCount = 1, pdfUrl, onClose }: LightboxProps) {
  const dialogRef = useDialog(onClose);
  const imageRef = useRef<HTMLImageElement>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const src = pageSrc(page);
  const hasPages = pageCount > 1;

  useEffect(() => setStatus('loading'), [src]);

  useEffect(() => {
    if (!hasPages) {
      return undefined;
    }
    const targets: Record<string, (current: number) => number> = {
      ArrowLeft: (current) => current - 1,
      PageUp: (current) => current - 1,
      ArrowRight: (current) => current + 1,
      PageDown: (current) => current + 1,
      Home: () => 1,
      End: () => pageCount,
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = targets[event.key];
      if (target) {
        event.preventDefault();
        setPage((current) => Math.min(Math.max(1, target(current)), pageCount));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hasPages, pageCount]);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="animate-lightbox-in fixed inset-0 z-[80] flex flex-col bg-black/65 backdrop-blur-md outline-none"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
        <p className="min-w-0 cursor-text select-text truncate text-sm font-semibold text-white">
          {title}
        </p>
        <button type="button" aria-label="Close" onClick={onClose} className={BAR_BUTTON}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        data-testid="lightbox-stage"
        className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4"
        onClick={(event) => {
          // A text selection dragged past the page ends here too: keep it open then.
          if (event.target === event.currentTarget && !window.getSelection()?.toString()) {
            onClose();
          }
        }}
      >
        {status === 'failed' ? (
          <p role="alert" className="flex flex-col items-center gap-2 text-sm text-white">
            <ImageOff className="h-8 w-8 opacity-70" aria-hidden="true" />
            This image could not be loaded.
          </p>
        ) : (
          <>
            {status === 'loading' && (
              <Loader2
                aria-hidden="true"
                className="absolute h-8 w-8 animate-spin text-white/80"
              />
            )}
            <img
              ref={imageRef}
              key={src}
              src={src}
              alt={hasPages ? `${title}, page ${page} of ${pageCount}` : title}
              onLoad={() => setStatus('ready')}
              onError={() => setStatus('failed')}
              className={`max-h-full max-w-full rounded-lg bg-white object-contain shadow-2xl transition-opacity duration-200 ${
                status === 'ready' ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {pdfUrl && (
              <PdfTextOverlay
                pdfUrl={pdfUrl}
                page={page}
                imageRef={imageRef}
                imageReady={status === 'ready'}
              />
            )}
          </>
        )}
      </div>

      {hasPages && (
        <nav
          aria-label={`${title} pages`}
          className="flex shrink-0 items-center justify-center gap-3 pb-4"
        >
          <button
            type="button"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className={BAR_BUTTON}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span aria-live="polite" className="cursor-text select-text text-xs text-white">
            Page {page} of {pageCount}
          </span>
          <button
            type="button"
            aria-label="Next page"
            disabled={page >= pageCount}
            onClick={() => setPage(page + 1)}
            className={BAR_BUTTON}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      )}
    </div>,
    document.body,
  );
}
