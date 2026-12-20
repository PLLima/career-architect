import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFPageProxy } from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

/** Opens PDF bytes with pdf.js; destroy the task when done with the document. */
export function openPdf(bytes: ArrayBuffer): PDFDocumentLoadingTask {
  return pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
}

/** Sets how many CSS pixels a PDF point takes, so the text follows the page's size. */
export function setTextLayerScale(layer: HTMLElement, scale: number): void {
  layer.style.setProperty('--total-scale-factor', String(scale));
}

/**
 * Lays the page's text over a picture of the page: invisible, but it can be
 * selected and copied. The layer fills `host`, which must be positioned and
 * have the page's proportions; `scale` is the host's width over the page's
 * width in points. Returns a function that stops a layer still being built.
 */
export function addPdfTextLayer(
  page: PDFPageProxy,
  host: HTMLElement,
  scale: number,
): { done: Promise<HTMLDivElement>; cancel: () => void } {
  const layer = document.createElement('div');
  layer.className = 'pdf-text-layer';
  layer.dataset.testid = 'pdf-text-layer';
  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: page.streamTextContent(),
    container: layer,
    viewport: page.getViewport({ scale: 1 }),
  });
  // pdf.js sizes the layer with CSS round(), which older WebKit lacks: fill the host instead.
  layer.style.width = '100%';
  layer.style.height = '100%';
  setTextLayerScale(layer, scale);
  const done = textLayer.render().then(() => {
    const end = document.createElement('div');
    end.className = 'endOfContent';
    layer.append(end);
    host.append(layer);
    return layer;
  });
  return { done, cancel: () => textLayer.cancel() };
}
