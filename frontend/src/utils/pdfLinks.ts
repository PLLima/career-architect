import type { PDFPageProxy } from 'pdfjs-dist';

export interface PdfLinkOverlay {
  href: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PdfViewportLike {
  width: number;
  height: number;
  scale?: number;
  transform?: readonly number[];
  convertToViewportRectangle?: (rect: number[]) => number[];
}

interface RawPdfAnnotation {
  subtype?: unknown;
  url?: unknown;
  unsafeUrl?: unknown;
  rect?: unknown;
}

interface TauriInternalsLike {
  invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

const ALLOWED_SCHEMES = ['https://', 'http://', 'mailto:', 'tel:'] as const;

export function isSafePdfLinkUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  return ALLOWED_SCHEMES.some((scheme) => lower.startsWith(scheme));
}

function toViewportBox(
  rect: readonly number[],
  viewport: PdfViewportLike,
): [number, number, number, number] {
  if (typeof viewport.convertToViewportRectangle === 'function') {
    const projected = viewport.convertToViewportRectangle([...rect]);
    if (Array.isArray(projected) && projected.length === 4) {
      return [projected[0], projected[1], projected[2], projected[3]];
    }
  }
  const [x1, y1, x2, y2] = rect;
  if (Array.isArray(viewport.transform) && viewport.transform.length === 6) {
    const [a, b, c, d, e, f] = viewport.transform;
    return [
      a * x1 + c * y1 + e,
      b * x1 + d * y1 + f,
      a * x2 + c * y2 + e,
      b * x2 + d * y2 + f,
    ];
  }
  const scale =
    typeof viewport.scale === 'number' && Number.isFinite(viewport.scale)
      ? viewport.scale
      : 1;
  return [
    x1 * scale,
    viewport.height - y1 * scale,
    x2 * scale,
    viewport.height - y2 * scale,
  ];
}

export function extractSafePdfLinks(
  annotations: readonly unknown[],
  viewport: PdfViewportLike,
): PdfLinkOverlay[] {
  const overlays: PdfLinkOverlay[] = [];

  for (const item of annotations) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const annot = item as RawPdfAnnotation;
    if (annot.subtype !== 'Link') {
      continue;
    }
    const candidateUrl = isSafePdfLinkUrl(annot.url)
      ? annot.url.trim()
      : isSafePdfLinkUrl(annot.unsafeUrl)
        ? annot.unsafeUrl.trim()
        : null;
    if (!candidateUrl) {
      continue;
    }
    if (
      !Array.isArray(annot.rect) ||
      annot.rect.length !== 4 ||
      !annot.rect.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      continue;
    }

    const [vx1, vy1, vx2, vy2] = toViewportBox(annot.rect, viewport);
    const left = Math.min(vx1, vx2);
    const top = Math.min(vy1, vy2);
    const width = Math.abs(vx2 - vx1);
    const height = Math.abs(vy2 - vy1);
    if (width < 1 || height < 1) {
      continue;
    }

    overlays.push({ href: candidateUrl, left, top, width, height });
  }

  return overlays;
}

/**
 * Makes the links of a page work through the selectable text above them: a click that selects
 * nothing is for the link below it. Were the links above, a text that is a link could not be
 * selected, because the mouse would drag the link away instead. `signal` ends it, for an
 * element that shows another page later.
 */
export function followLinksUnderText(page: HTMLElement, signal?: AbortSignal): void {
  const linkUnder = ({ clientX, clientY }: MouseEvent) =>
    document
      .elementsFromPoint(clientX, clientY)
      .find((element) => element instanceof HTMLAnchorElement);

  let pointed: HTMLAnchorElement | undefined;
  const point = (link?: HTMLAnchorElement) => {
    pointed?.removeAttribute('data-pointed');
    link?.setAttribute('data-pointed', '');
    page.title = link?.title ?? '';
    pointed = link;
  };
  page.addEventListener('mousemove', (event) => point(linkUnder(event)), { signal });
  page.addEventListener('mouseleave', () => point(), { signal });
  page.addEventListener(
    'click',
    (event) => {
      const hasSelected = window.getSelection()?.isCollapsed === false;
      if (!hasSelected && !(event.target instanceof HTMLAnchorElement)) {
        linkUnder(event)?.click();
      }
    },
    { signal },
  );
  signal?.addEventListener('abort', () => point());
}

/**
 * Adds the links of a page over its picture in `host`, which must be positioned and have the
 * proportions of the page. They grow and shrink with it. A page whose links cannot be read
 * still shows; only its links do nothing then.
 */
export async function addPdfLinks(
  page: PDFPageProxy,
  host: HTMLElement,
  signal?: AbortSignal,
): Promise<void> {
  const viewport = page.getViewport({ scale: 1 });
  const annotations = await page.getAnnotations({ intent: 'display' }).catch(() => []);
  if (signal?.aborted) {
    return;
  }
  const share = (length: number, whole: number) => `${(100 * length) / whole}%`;
  for (const link of extractSafePdfLinks(annotations, viewport)) {
    const anchor = document.createElement('a');
    anchor.dataset.testid = 'pdf-link-overlay';
    anchor.href = link.href;
    if (!/^(?:mailto|tel):/i.test(link.href)) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    anchor.title = link.href;
    anchor.setAttribute('aria-label', `Open ${link.href}`);
    anchor.style.left = share(link.left, viewport.width);
    anchor.style.top = share(link.top, viewport.height);
    anchor.style.width = share(link.width, viewport.width);
    anchor.style.height = share(link.height, viewport.height);
    anchor.className =
      'absolute cursor-pointer rounded-[2px] transition-colors data-pointed:bg-accent/10 data-pointed:ring-1 data-pointed:ring-accent/40';
    host.append(anchor);
  }
  followLinksUnderText(host, signal);
}

/**
 * Open a validated external URL via the native Tauri host command when running
 * inside the desktop WebView (returning `true` so callers can prevent default
 * WebKitGTK link handling), or return `false` in a regular browser tab.
 */
export function openViaTauriIfAvailable(url: string): boolean {
  if (!isSafePdfLinkUrl(url)) {
    return false;
  }
  const tauriInternals = (
    window as unknown as { __TAURI_INTERNALS__?: TauriInternalsLike }
  ).__TAURI_INTERNALS__;
  if (typeof tauriInternals?.invoke === 'function') {
    void tauriInternals.invoke('open_external_url', { url }).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
    return true;
  }
  return false;
}

/**
 * Derive the companion backend Poppler PNG page URL for a `/api/artifacts/{id}/pdf`
 * preview URL so WebKitGTK can render crisp server-rasterized pages without hitting
 * Canvas2D memory/command-buffer limits on photo-bearing CVs.
 */
export function buildPopplerPageUrl(
  pdfUrl: string,
  pageNumber: number,
  dpi: number,
): string | null {
  try {
    const parsed = new URL(pdfUrl, window.location.origin);
    if (!parsed.pathname.endsWith('/pdf')) {
      return null;
    }
    parsed.pathname = `${parsed.pathname.slice(0, -4)}/pages/${pageNumber}.png`;
    parsed.searchParams.set(
      'dpi',
      String(Math.min(300, Math.max(72, Math.round(dpi)))),
    );
    return parsed.toString();
  } catch {
    return null;
  }
}
