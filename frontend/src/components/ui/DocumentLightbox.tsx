import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAvailableWidth } from '../../hooks/useAvailableWidth';
import { zoomedBy } from '../../utils/zoom';
import { PictureFailed, PictureLoading } from './Lightbox';
import { LightboxFrame } from './LightboxFrame';
import { PdfTextOverlay } from './PdfTextOverlay';
import { ZoomButtons } from './ZoomButtons';
import { BAR_BUTTON } from './lightboxButtons';

/** From a whole page in a small window to its smallest print. */
const ZOOM = { min: 0.4, max: 2.05 };
/** How large a point of the page is at 100%, when the window is wide enough: easy to read. */
const FULL_SCALE = 1.6;
/** The margin on both sides of a page, which its container has as a class. */
const MARGINS = 32;
const POINTS_PER_INCH = 72;
/** The width of a page of A4 in points, until the first picture tells the real one. */
const A4_WIDTH = 595;
/** What the service draws. Beyond that, a picture is stretched a little. */
const DPI = { min: 36, max: 300 };
/** How far an arrow key moves a page, in pixels. */
const ARROW_STEP = 80;

interface DocumentLightboxProps {
  /** Names the dialog and the pictures of its pages. */
  title: string;
  /** Address of the picture of a 1-based page, with its dots per inch. */
  pageSrc: (page: number, dpi: number) => string;
  pageCount?: number;
  /** The PDF the pages come from, so that their text and their links can be used. */
  pdfUrl?: string;
  onClose: () => void;
}

/** A picture that has loaded. */
interface Drawn {
  page: number;
  dpi: number;
  width: number;
}

/** Moves the pane while there is more to see that way, and says whether it did. */
function scrolls(pane: HTMLElement, side: 'top' | 'left', by: number): boolean {
  const [at, shown, all] =
    side === 'top'
      ? [pane.scrollTop, pane.clientHeight, pane.scrollHeight]
      : [pane.scrollLeft, pane.clientWidth, pane.scrollWidth];
  // Sizes can be fractions of a pixel, and these numbers are not.
  const isMore = by > 0 ? at + shown < all - 1 : at > 1;
  if (isMore) {
    pane[side === 'top' ? 'scrollTop' : 'scrollLeft'] = at + by;
  }
  return isMore;
}

/**
 * Shows the pages of a document over most of the window, large enough to read, one at a time.
 * Each is drawn exactly as large as it is shown, because letters blur when a picture is resized.
 *
 * Arrow keys and Page Up/Down move a page that is larger than the window, and turn it at its
 * end; Home and End go to the first and the last one; `+`, `-` and `0` zoom. Escape or a click
 * outside the page closes it. With `pdfUrl`, text can be selected and copied, and links open.
 */
export function DocumentLightbox({
  title,
  pageSrc,
  pageCount = 1,
  pdfUrl,
  onClose,
}: DocumentLightboxProps) {
  const paneRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [failedSrc, setFailedSrc] = useState('');
  const available = useAvailableWidth(paneRef, Number.POSITIVE_INFINITY);

  const dots = window.devicePixelRatio || 1;
  const points = drawn ? (drawn.width / drawn.dpi) * POINTS_PER_INCH : A4_WIDTH;
  const fit = available === null ? 1 : Math.min(1, (available - MARGINS) / (points * FULL_SCALE));
  const rawDpi = POINTS_PER_INCH * FULL_SCALE * fit * zoom * dots;
  // Rounding up while fitting to the pane can push the page past `available` and scroll sideways.
  const sharpDpi = Math.max(
    1,
    zoom <= 1 && fit < 1 ? Math.floor(rawDpi + 1e-9) : Math.round(rawDpi),
  );
  const dpi = Math.min(DPI.max, Math.max(DPI.min, sharpDpi));
  const src = pageSrc(page, dpi);
  // One dot of a picture with these dots per inch is one dot of the screen.
  const width = (points * sharpDpi) / POINTS_PER_INCH / dots;
  const isReady = drawn?.page === page;

  const turnTo = (next: number) => {
    const target = Math.min(Math.max(1, next), pageCount);
    if (target !== page) {
      setPage(target);
      paneRef.current?.scrollTo?.({ top: 0 });
    }
  };

  // What is in the middle of the pane stays there when the size of the page changes.
  const middleRef = useRef(0);
  const zoomTo = (next: number) => {
    const pane = paneRef.current;
    middleRef.current = pane ? (pane.scrollTop + pane.clientHeight / 2) / (pane.scrollHeight || 1) : 0;
    setZoom(next);
  };
  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (pane && middleRef.current > 0) {
      pane.scrollTop = middleRef.current * pane.scrollHeight - pane.clientHeight / 2;
      pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) / 2;
    }
  }, [zoom]);

  const handleKey = (event: KeyboardEvent) => {
    const pane = paneRef.current;
    if (!pane || event.altKey) {
      return;
    }
    const scrollOrTurn = (side: 'top' | 'left', by: number) => () => {
      if (!scrolls(pane, side, by)) {
        turnTo(page + Math.sign(by));
      }
    };
    const pageful = Math.max(pane.clientHeight * 0.9, 1);
    const moves: Record<string, () => void> = {
      ArrowLeft: scrollOrTurn('left', -ARROW_STEP),
      ArrowRight: scrollOrTurn('left', ARROW_STEP),
      PageUp: scrollOrTurn('top', -pageful),
      PageDown: scrollOrTurn('top', pageful),
      ArrowUp: () => scrolls(pane, 'top', -ARROW_STEP),
      ArrowDown: () => scrolls(pane, 'top', ARROW_STEP),
      Home: () => turnTo(1),
      End: () => turnTo(pageCount),
    };
    const zooms: Record<string, () => void> = {
      '+': () => zoomTo(zoomedBy(zoom, 1, ZOOM)),
      '=': () => zoomTo(zoomedBy(zoom, 1, ZOOM)),
      '-': () => zoomTo(zoomedBy(zoom, -1, ZOOM)),
      '0': () => zoomTo(1),
    };
    // Ctrl and Cmd are part of the shortcuts to zoom in other programs, but of no other key here.
    const act = zooms[event.key] ?? (event.ctrlKey || event.metaKey ? undefined : moves[event.key]);
    if (act) {
      event.preventDefault();
      act();
    }
  };
  const latestKey = useRef(handleKey);
  latestKey.current = handleKey;
  useEffect(() => {
    const listen = (event: KeyboardEvent) => latestKey.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  return (
    <LightboxFrame title={title} onClose={onClose}>
      <div
        ref={paneRef}
        role="region"
        aria-label={`Page ${page} of ${title}`}
        tabIndex={0}
        data-testid="lightbox-pane"
        data-fitted-width={available ?? undefined}
        data-zoomed={zoom > 1 || undefined}
        className="min-h-0 flex-1 overflow-auto"
      >
        <div
          data-testid="lightbox-stage"
          className="flex min-h-full w-max min-w-full items-center justify-center px-4 pb-4"
          onClick={(event) => {
            // Text that is selected past the edge of the page ends in a click here, too.
            if (event.target === event.currentTarget && !window.getSelection()?.toString()) {
              onClose();
            }
          }}
        >
          {failedSrc === src ? (
            <PictureFailed />
          ) : (
            <div
              className="relative flex items-center justify-center"
              style={{ width, minHeight: isReady ? undefined : width * Math.SQRT2 }}
            >
              {!isReady && <PictureLoading />}
              <img
                ref={imageRef}
                key={page}
                src={src}
                alt={pageCount > 1 ? `${title}, page ${page} of ${pageCount}` : title}
                onLoad={(event) => {
                  setDrawn({ page, dpi, width: event.currentTarget.naturalWidth || points });
                }}
                onError={() => setFailedSrc(src)}
                className={`block w-full rounded-lg bg-white shadow-2xl transition-opacity duration-200 ${
                  isReady ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {pdfUrl && (
                <PdfTextOverlay pdfUrl={pdfUrl} page={page} imageRef={imageRef} imageReady={isReady} />
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-6 gap-y-2 px-4 py-3">
        {pageCount > 1 && (
          <nav aria-label={`${title} pages`} className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => turnTo(page - 1)}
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
              onClick={() => turnTo(page + 1)}
              className={BAR_BUTTON}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </nav>
        )}
        <div role="group" aria-label="Zoom" className="flex items-center gap-1.5">
          <ZoomButtons
            zoom={zoom}
            range={ZOOM}
            onZoom={zoomTo}
            iconClass={BAR_BUTTON}
            numberClass={`${BAR_BUTTON} min-w-14 tabular-nums`}
          />
        </div>
      </div>
    </LightboxFrame>
  );
}
