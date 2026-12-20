import type { PDFDocumentProxy } from 'pdfjs-dist';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { addPdfTextLayer, openPdf, setTextLayerScale } from '../../utils/pdfText';

interface PdfTextOverlayProps {
  /** Address of the PDF the picture shows. */
  pdfUrl: string;
  /** The 1-based page the picture shows. */
  page: number;
  /** The page's picture, in a positioned parent. */
  imageRef: RefObject<HTMLImageElement | null>;
  /** Whether the picture has loaded, so its size is known. */
  imageReady: boolean;
}

/** Loads a PDF once, for as long as the overlay is shown. */
function usePdfDocument(pdfUrl: string): PDFDocumentProxy | null {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;
    const load = async () => {
      const response = await fetch(pdfUrl, { signal: controller.signal });
      if (!response.ok) {
        return;
      }
      const bytes = await response.arrayBuffer();
      if (cancelled) {
        return;
      }
      const task = openPdf(bytes);
      destroy = () => task.destroy();
      const doc = await task.promise;
      if (!cancelled) {
        setPdf(doc);
      }
    };
    // Without the PDF the page stays a picture: only its text cannot be selected.
    load().catch(() => undefined);
    return () => {
      cancelled = true;
      controller.abort();
      setPdf(null);
      void destroy?.();
    };
  }, [pdfUrl]);

  return pdf;
}

/**
 * Lays the text of a PDF page over its picture, invisible but selectable, so
 * it can be copied. It follows the picture as the window resizes.
 */
export function PdfTextOverlay({ pdfUrl, page, imageRef, imageReady }: PdfTextOverlayProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pdf = usePdfDocument(pdfUrl);

  useEffect(() => {
    const host = hostRef.current;
    const image = imageRef.current;
    if (!pdf || !host || !image || !imageReady || page > pdf.numPages) {
      return undefined;
    }
    let cancelled = false;
    let cancelLayer = () => {};
    let pageWidth = 0;
    const place = () => {
      host.style.left = `${image.offsetLeft}px`;
      host.style.top = `${image.offsetTop}px`;
      host.style.width = `${image.offsetWidth}px`;
      host.style.height = `${image.offsetHeight}px`;
      const layer = host.firstElementChild;
      if (layer instanceof HTMLElement && pageWidth > 0) {
        setTextLayerScale(layer, image.offsetWidth / pageWidth);
      }
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    observer?.observe(image);
    if (image.parentElement) {
      observer?.observe(image.parentElement);
    }
    pdf
      .getPage(page)
      .then((pdfPage) => {
        if (cancelled) {
          return undefined;
        }
        pageWidth = pdfPage.getViewport({ scale: 1 }).width;
        place();
        const layer = addPdfTextLayer(pdfPage, host, image.offsetWidth / pageWidth);
        cancelLayer = layer.cancel;
        return layer.done;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      cancelLayer();
      observer?.disconnect();
      host.replaceChildren();
    };
  }, [pdf, page, imageRef, imageReady]);

  return <div ref={hostRef} data-testid="pdf-text-overlay" className="absolute" />;
}
