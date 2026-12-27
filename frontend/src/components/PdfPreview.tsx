import {
  AlertTriangle,
  ExternalLink,
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { countOf } from '../utils/countOf';
import { PageButtons } from './PaginationControls';
import {
  buildPopplerPageUrl,
  extractSafePdfLinks,
  followLinksUnderText,
} from '../utils/pdfLinks';
import { errorMessage } from '../utils/errorMessage';
import { addPdfTextLayer, openPdf } from '../utils/pdfText';

interface PdfPreviewProps {
  pdfUrl: string | null;
  pageCount: number | null;
  pageOverflow: boolean;
  isSinglePageStrategy: boolean;
  maxPages?: number | null;
  compileSuccess: boolean | null;
  /**
   * Beside the code, from the `xl` width where the Studio splits side by side,
   * one page shows at a time with page buttons below it, so the pane stays as
   * tall as one page. Narrower, or alone, every page shows one under the other.
   */
  pagedBeside?: boolean;
}

/** Hides a page beside the code; Tailwind finds the class here. */
const HIDDEN_BESIDE = 'xl:hidden';

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.15;
/** How large a page is drawn at 100% when the pane is wide enough for it. */
const FULL_SCALE = 1.15;
/** No page is wider than this at 100%, so a wider pane changes nothing. */
const WIDEST_PAGE = 1200;
const RESIZE_SETTLE_MS = 150;

/**
 * The width a page can take in the scrolling pane without being cut, kept up to
 * date (once the resizing stops) as the window changes; null when unknown.
 */
function useAvailableWidth(paneRef: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane) {
      return;
    }
    const measure = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(pane);
      const inside = pane.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0);
      setWidth(inside > 0 ? Math.min(inside, WIDEST_PAGE) : null);
    };
    measure();
    if (typeof ResizeObserver !== 'function') {
      return;
    }
    let settled = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(settled);
      settled = window.setTimeout(measure, RESIZE_SETTLE_MS);
    });
    observer.observe(pane);
    return () => {
      window.clearTimeout(settled);
      observer.disconnect();
    };
  }, [paneRef]);

  return width;
}

export function PdfPreview({
  pdfUrl,
  pageCount,
  pageOverflow,
  isSinglePageStrategy,
  maxPages,
  compileSuccess,
  pagedBeside = false,
}: PdfPreviewProps) {
  const [zoom, setZoom] = useState(1.0);
  const [renderedPages, setRenderedPages] = useState<number>(0);
  const [chosenPage, setChosenPage] = useState(1);
  // A new PDF, such as one compiled again, keeps the open page while it still has it.
  const openPage = Math.min(chosenPage, Math.max(renderedPages, 1));
  const openPageRef = useRef(openPage);
  openPageRef.current = openPage;
  const pagedRef = useRef(pagedBeside);
  pagedRef.current = pagedBeside;
  const [loading, setLoading] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const pagesContainerRef = useRef<HTMLDivElement | null>(null);
  const availableWidth = useAvailableWidth(paneRef);

  useEffect(() => {
    const container = pagesContainerRef.current;
    if (!pdfUrl || !container) {
      if (container) {
        container.innerHTML = '';
      }
      setRenderedPages(0);
      setRenderError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const abortController = new AbortController();
    const createdObjectUrls: string[] = [];

    function revokeObjectUrls() {
      if (typeof URL.revokeObjectURL === 'function') {
        for (const url of createdObjectUrls) {
          URL.revokeObjectURL(url);
        }
      }
      createdObjectUrls.length = 0;
    }

    async function renderPdf() {
      if (!pdfUrl || !container) {
        return;
      }
      setLoading(true);
      setRenderError(null);
      try {
        const response = await fetch(pdfUrl, { signal: abortController.signal });
        if (!response.ok) {
          throw new Error(`Unable to fetch the PDF preview (HTTP ${response.status}).`);
        }
        const bytes = await response.arrayBuffer();
        if (cancelled) {
          return;
        }

        const loadingTask = openPdf(bytes);
        const pdfDoc = await loadingTask.promise;
        try {
          if (cancelled) {
            return;
          }

          const dpr = window.devicePixelRatio || 1;
          let popplerAvailable = typeof URL.createObjectURL === 'function';

          for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
            const page = await pdfDoc.getPage(pageNum);
            if (cancelled) {
              return;
            }
            // At 100% a page fills the pane at most; zooming in is what makes it scroll sideways.
            const fullWidth = page.getViewport({ scale: FULL_SCALE }).width;
            const fit = availableWidth === null ? 1 : Math.min(1, availableWidth / fullWidth);
            const renderScale = zoom * FULL_SCALE * fit;
            const renderDpi = Math.min(300, Math.max(96, Math.round(72 * renderScale * dpr)));
            const viewport = page.getViewport({ scale: renderScale });
            const pageWidth = Math.floor(viewport.width);
            const pageHeight = Math.floor(viewport.height);

            const pageWrapper = document.createElement('div');
            pageWrapper.dataset.testid = 'pdf-page-container';
            pageWrapper.dataset.page = String(pageNum);
            pageWrapper.className =
              'relative mx-auto rounded-md bg-white shadow-lg ring-1 ring-black/10';
            pageWrapper.style.width = `${pageWidth}px`;
            pageWrapper.style.height = `${pageHeight}px`;
            pageWrapper.classList.toggle(
              HIDDEN_BESIDE,
              pagedRef.current && pageNum !== openPageRef.current,
            );

            let renderedViaPoppler = false;
            if (popplerAvailable) {
              const pagePngUrl = buildPopplerPageUrl(pdfUrl, pageNum, renderDpi);
              if (pagePngUrl) {
                try {
                  const pngResponse = await fetch(pagePngUrl, {
                    signal: abortController.signal,
                  });
                  const contentType = (
                    pngResponse.headers.get('content-type') || ''
                  ).toLowerCase();
                  if (pngResponse.ok && contentType.startsWith('image/png')) {
                    const pngBlob = await pngResponse.blob();
                    if (cancelled) {
                      return;
                    }
                    const objectUrl = URL.createObjectURL(pngBlob);
                    createdObjectUrls.push(objectUrl);

                    const img = document.createElement('img');
                    img.dataset.testid = 'pdf-page-image';
                    img.src = objectUrl;
                    img.alt = `PDF page ${pageNum}`;
                    img.draggable = false;
                    img.className = 'block h-full w-full select-none rounded-md';
                    pageWrapper.appendChild(img);
                    renderedViaPoppler = true;
                  } else {
                    popplerAvailable = false;
                  }
                } catch (pngErr) {
                  if ((pngErr as Error).name === 'AbortError') {
                    throw pngErr;
                  }
                  popplerAvailable = false;
                }
              } else {
                popplerAvailable = false;
              }
            }

            if (!renderedViaPoppler) {
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                continue;
              }
              canvas.width = Math.floor(viewport.width * dpr);
              canvas.height = Math.floor(viewport.height * dpr);
              canvas.style.width = `${pageWidth}px`;
              canvas.style.height = `${pageHeight}px`;
              canvas.className = 'block rounded-md';

              await page.render({
                canvasContext: ctx,
                viewport,
                canvas,
                transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
              }).promise;
              pageWrapper.appendChild(canvas);
            }

            // Selectable text over the picture and its links. Without it the page
            // still shows; only its text cannot be selected.
            try {
              await addPdfTextLayer(page, pageWrapper, renderScale).done;
            } catch {
              // Nothing to add.
            }

            if (typeof page.getAnnotations === 'function') {
              const annotations = await page.getAnnotations({ intent: 'display' });
              const linkOverlays = extractSafePdfLinks(annotations, viewport);
              for (const link of linkOverlays) {
                const anchor = document.createElement('a');
                anchor.dataset.testid = 'pdf-link-overlay';
                anchor.href = link.href;
                if (!link.href.toLowerCase().startsWith('mailto:') && !link.href.toLowerCase().startsWith('tel:')) {
                  anchor.target = '_blank';
                  anchor.rel = 'noopener noreferrer';
                }
                anchor.title = link.href;
                anchor.setAttribute('aria-label', `Open ${link.href}`);
                anchor.style.position = 'absolute';
                anchor.style.left = `${link.left}px`;
                anchor.style.top = `${link.top}px`;
                anchor.style.width = `${link.width}px`;
                anchor.style.height = `${link.height}px`;
                anchor.className =
                  'cursor-pointer rounded-[2px] transition-colors data-pointed:bg-accent/10 data-pointed:ring-1 data-pointed:ring-accent/40';
                pageWrapper.appendChild(anchor);
              }
              followLinksUnderText(pageWrapper);
            }

            if (!cancelled) {
              // The pages shown until now stay until there is something to replace them.
              if (pageNum === 1) {
                container.replaceChildren(pageWrapper);
              } else {
                container.appendChild(pageWrapper);
              }
            }
          }

          if (!cancelled) {
            setRenderedPages(pdfDoc.numPages);
          }
        } finally {
          await loadingTask.destroy();
        }
      } catch (err) {
        if (!cancelled && (err as Error).name !== 'AbortError') {
          setRenderError(
            errorMessage(err, 'The PDF preview could not be rendered.'),
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void renderPdf();

    return () => {
      cancelled = true;
      abortController.abort();
      revokeObjectUrls();
    };
  }, [pdfUrl, zoom, availableWidth]);

  useEffect(() => {
    for (const page of Array.from(pagesContainerRef.current?.children ?? [])) {
      const shown = (page as HTMLElement).dataset.page === String(openPage);
      page.classList.toggle(HIDDEN_BESIDE, pagedBeside && !shown);
    }
  }, [openPage, pagedBeside, renderedPages]);

  const showPageButtons = pagedBeside && renderedPages > 1;

  const effectivePages = pageCount ?? (renderedPages > 0 ? renderedPages : null);
  const resolvedMaxPages =
    maxPages !== undefined ? maxPages : isSinglePageStrategy ? 1 : null;

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="cursor-text select-text text-xs font-semibold text-text-primary">
            PDF Preview
          </span>
          {effectivePages !== null && (
            <span
              data-testid="page-count-badge"
              className={`inline-flex cursor-text select-text items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                pageOverflow
                  ? 'bg-red-500/15 text-danger ring-1 ring-red-500/30'
                  : resolvedMaxPages !== null
                    ? 'bg-emerald-500/15 text-success'
                    : 'bg-surface-elevated text-text-secondary'
              }`}
            >
              {pageOverflow && <AlertTriangle className="h-3 w-3" />}
              {countOf(effectivePages, 'page')}
              {resolvedMaxPages !== null && !pageOverflow
                ? ` / ${resolvedMaxPages} max`
                : ''}
              {pageOverflow ? ' • Overflow!' : ''}
            </span>
          )}
          {compileSuccess === false && (
            <span className="cursor-text select-text rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-medium text-danger">
              Compile errors
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out PDF"
            title="Zoom out"
            disabled={!pdfUrl || zoom <= MIN_ZOOM}
            onClick={() =>
              setZoom((prev) => Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2))))
            }
            className="inline-flex h-7 w-7 cursor-zoom-out items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-text-secondary transition-colors enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={`${Math.round(zoom * 100)}%, reset PDF zoom`}
            title="Reset zoom to 100%"
            disabled={!pdfUrl}
            onClick={() => setZoom(1.0)}
            className="cursor-pointer select-none rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in PDF"
            title="Zoom in"
            disabled={!pdfUrl || zoom >= MAX_ZOOM}
            onClick={() =>
              setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))))
            }
            className="inline-flex h-7 w-7 cursor-zoom-in items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-text-secondary transition-colors enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          {pdfUrl && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open PDF in new tab"
              title="Open PDF in new tab"
              className="ml-1 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-text-secondary transition-colors hover:text-text-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      <div
        ref={paneRef}
        role="region"
        aria-label="PDF pages"
        tabIndex={0}
        className={`relative min-h-0 flex-1 overflow-auto bg-surface-base/70 p-4 [scrollbar-gutter:stable] ${
          loading ? 'cursor-progress' : ''
        }`}
      >
        {!pdfUrl && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-text-muted">
            <FileText className="h-10 w-10 opacity-40" />
            <p className="cursor-text select-text text-xs font-medium text-text-secondary">
              No compiled PDF yet
            </p>
            <p className="max-w-xs cursor-text select-text text-[11px]">
              Generate a document or click Recompile (Ctrl+Enter) to preview the rendered
              PDF here.
            </p>
          </div>
        )}

        {loading && (
          <div className="mb-3 flex items-center justify-center gap-2 text-xs text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            <span className="cursor-text select-text">Rendering PDF preview...</span>
          </div>
        )}

        {renderError && (
          <div
            role="alert"
            className="mx-auto max-w-md cursor-text select-text rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-danger"
          >
            {renderError}
          </div>
        )}

        <div
          ref={pagesContainerRef}
          data-testid="pdf-pages-container"
          className={pdfUrl ? `space-y-4 ${pagedBeside ? 'xl:space-y-0' : ''}` : 'hidden'}
        />
      </div>

      {showPageButtons && (
        <nav
          aria-label="PDF page"
          className="hidden flex-wrap items-center justify-center gap-x-3 gap-y-1.5 border-t border-border-subtle px-3 py-2 xl:flex"
        >
          <p className="cursor-text select-text text-xs text-text-muted" aria-live="polite">
            Page {openPage} of {renderedPages}
          </p>
          <PageButtons page={openPage} pageCount={renderedPages} onPageChange={setChosenPage} />
        </nav>
      )}
    </div>
  );
}
