import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useExternalLinks } from '../hooks/useExternalLinks';
import { buildPopplerPageUrl } from '../utils/pdfLinks';
import { PdfPreview } from './PdfPreview';

const mockRender = vi.fn(() => ({ promise: Promise.resolve() }));
const pdfPages = vi.hoisted(() => ({ count: 1 }));
const mockGetAnnotations = vi.fn(async () => [] as unknown[]);
const textLayer = vi.hoisted(() => ({
  render: vi.fn((container: HTMLElement) => {
    const span = document.createElement('span');
    span.textContent = 'Quant Research Analyst';
    container.append(span);
    return Promise.resolve();
  }),
}));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  TextLayer: class {
    private readonly container: HTMLElement;
    constructor({ container }: { container: HTMLElement }) {
      this.container = container;
    }
    render() {
      return textLayer.render(this.container);
    }
    cancel() {}
  },
  getDocument: vi.fn(() => ({
    destroy: vi.fn(async () => undefined),
    promise: Promise.resolve({
      numPages: pdfPages.count,
      getPage: vi.fn(async () => ({
        getViewport: ({ scale = 1 }: { scale?: number } = {}) => ({
          width: 595 * scale,
          height: 842 * scale,
          convertToViewportRectangle: (rect: number[]) => rect,
        }),
        render: mockRender,
        getAnnotations: mockGetAnnotations,
        streamTextContent: () => ({ items: [] }),
      })),
    }),
  })),
}));

describe('PdfPreview', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    mockRender.mockClear();
    mockGetAnnotations.mockReset();
    mockGetAnnotations.mockResolvedValue([]);
    pdfPages.count = 1;
  });

  it('shows one page at a time beside the code, with page buttons below it', async () => {
    pdfPages.count = 3;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async () => new Response(new Uint8Array([0x25]))),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as unknown as CanvasRenderingContext2D,
    );
    const props = {
      pdfUrl: 'http://127.0.0.1:8000/files/cv',
      pageCount: 3,
      pageOverflow: false,
      isSinglePageStrategy: false,
      compileSuccess: true,
    };
    const hiddenBeside = () =>
      screen.getAllByTestId('pdf-page-container').map((page) => page.classList.contains('xl:hidden'));
    const { rerender } = render(<PdfPreview {...props} pagedBeside />);
    await waitFor(() => expect(screen.getAllByTestId('pdf-page-container')).toHaveLength(3));
    expect(hiddenBeside()).toEqual([false, true, true]);
    const pages = screen.getByRole('navigation', { name: 'PDF page' });
    expect(pages).toHaveTextContent('Page 1 of 3');

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(hiddenBeside()).toEqual([true, false, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    expect(hiddenBeside()).toEqual([true, true, false]);
    expect(screen.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page');
    // One background and one text color, so the number shows in every theme.
    const current = screen.getByRole('button', { name: 'Page 3' });
    expect(current).toHaveClass('bg-accent', 'text-white');
    expect(current).not.toHaveClass('bg-surface-panel');
    expect(current).not.toHaveClass('text-text-secondary');

    // Alone, or above the code, every page shows.
    rerender(<PdfPreview {...props} />);
    expect(hiddenBeside()).toEqual([false, false, false]);
    expect(screen.queryByRole('navigation', { name: 'PDF page' })).not.toBeInTheDocument();
  });

  it('derives Poppler page PNG URLs only for artifact /pdf endpoints', () => {
    expect(
      buildPopplerPageUrl('http://127.0.0.1:8000/api/artifacts/art-1/pdf', 2, 144),
    ).toBe('http://127.0.0.1:8000/api/artifacts/art-1/pages/2.png?dpi=144');
    expect(
      buildPopplerPageUrl('http://127.0.0.1:8000/api/artifacts/art-1/pdf?v=42', 1, 500),
    ).toBe('http://127.0.0.1:8000/api/artifacts/art-1/pages/1.png?v=42&dpi=300');
    expect(buildPopplerPageUrl('https://example.com/resume.bin', 1, 150)).toBeNull();
  });

  it('renders crisp Poppler PNG pages with clickable link overlays and revokes blob URLs on unmount', async () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-page-1');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });

    try {
      mockGetAnnotations.mockResolvedValue([
        { subtype: 'Link', url: 'https://github.com/PLLima', rect: [10, 10, 120, 30] },
      ]);

      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockImplementation(async (input) => {
          const url = String(input);
          if (url.includes('/pages/1.png')) {
            return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
              status: 200,
              headers: { 'Content-Type': 'image/png' },
            });
          }
          return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' },
          });
        }),
      );

      const { unmount } = render(
        <PdfPreview
          pdfUrl="http://127.0.0.1:8000/api/artifacts/art-poppler/pdf"
          pageCount={1}
          pageOverflow={false}
          isSinglePageStrategy={true}
          compileSuccess={true}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('pdf-page-image')).toBeInTheDocument();
      });

      expect(screen.getByTestId('pdf-page-image')).toHaveAttribute(
        'src',
        'blob:mock-page-1',
      );
      expect(screen.getByTestId('pdf-link-overlay')).toHaveAttribute(
        'href',
        'https://github.com/PLLima',
      );
      expect(mockRender).not.toHaveBeenCalled();
      // The page's text can be selected, and a click on it reaches the link below.
      const text = screen.getByTestId('pdf-text-layer');
      expect(text).toHaveTextContent('Quant Research Analyst');
      expect(text.style.getPropertyValue('--total-scale-factor')).toBe('1.15');
      const link = screen.getByTestId('pdf-link-overlay');
      const followed = vi.fn((event: Event) => event.preventDefault());
      link.addEventListener('click', followed);
      document.elementsFromPoint = () => [text, link];
      fireEvent.click(text);
      expect(followed).toHaveBeenCalledOnce();

      unmount();
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-page-1');
    } finally {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: originalCreate,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: originalRevoke,
      });
    }
  });

  it('falls back to pdf.js canvas with transform when Poppler PNG returns 501 and clears on null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/pages/')) {
          return new Response('pdftoppm unavailable', { status: 501 });
        }
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as unknown as CanvasRenderingContext2D,
    );

    const { rerender } = render(
      <PdfPreview
        pdfUrl="http://127.0.0.1:8000/api/artifacts/art-1/pdf"
        pageCount={1}
        pageOverflow={false}
        isSinglePageStrategy={true}
        compileSuccess={true}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('pdf-page-container')).toBeInTheDocument();
    });
    const pagesContainer = screen.getByTestId('pdf-pages-container');
    expect(pagesContainer.querySelector('canvas')).not.toBeNull();
    expect(mockRender).toHaveBeenCalledTimes(1);

    // Resetting pdfUrl to null must wipe the stale canvas so it never renders under the placeholder
    rerender(
      <PdfPreview
        pdfUrl={null}
        pageCount={null}
        pageOverflow={false}
        isSinglePageStrategy={true}
        compileSuccess={null}
      />,
    );

    expect(screen.getByText(/No compiled PDF yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId('pdf-page-container')).not.toBeInTheDocument();
    expect(pagesContainer.innerHTML).toBe('');
    expect(pagesContainer).toHaveClass('hidden');
  });

  it('fits a page to a narrow pane at 100%, and again once the window is resized', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const resized: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resized.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    let paneWidth = 400;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => paneWidth);
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async () => new Response(new Uint8Array([0x25]))),
    );
    const pageWidth = () => screen.queryByTestId('pdf-page-container')?.style.width;
    const resizeTo = (width: number) => {
      paneWidth = width;
      act(() => {
        resized.forEach((callback) => callback([], {} as ResizeObserver));
        vi.advanceTimersByTime(200);
      });
    };

    try {
      const { unmount } = render(
        <PdfPreview
          pdfUrl="http://127.0.0.1:8000/files/fit"
          pageCount={1}
          pageOverflow={false}
          isSinglePageStrategy={true}
          compileSuccess={true}
        />,
      );
      await waitFor(() => expect(pageWidth()).toBe('400px'));
      // Zooming in goes past the pane, which then scrolls.
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in PDF' }));
      await waitFor(() => expect(parseInt(pageWidth()!, 10)).toBeGreaterThan(450));
      fireEvent.click(screen.getByRole('button', { name: /reset PDF zoom/ }));

      // A wide pane shows the page at its full size, not larger.
      resizeTo(900);
      await waitFor(() => expect(pageWidth()).toBe('684px'));
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles zoom controls, overflow/error badges, HTTP fetch errors, and Tauri link clicks', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response('Server error', { status: 500 }),
      ),
    );

    const { rerender } = render(
      <PdfPreview
        pdfUrl="http://127.0.0.1:8000/api/artifacts/art-err/pdf"
        pageCount={2}
        pageOverflow={true}
        isSinglePageStrategy={true}
        compileSuccess={false}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/HTTP 500/);
    });
    expect(screen.getByTestId('page-count-badge')).toHaveTextContent(
      /2 pages.*Overflow!/,
    );
    // Red is never the only sign.
    for (const state of [/Overflow!/, 'Compile errors']) {
      expect(screen.getByText(state).querySelector('svg')).toBeInTheDocument();
    }

    // Zoom in, zoom out, reset zoom + Tauri open link
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in PDF' }));
    expect(screen.getByRole('button', { name: '115%, reset PDF zoom' })).toHaveTextContent('115%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out PDF' }));
    expect(screen.getByRole('button', { name: '100%, reset PDF zoom' })).toHaveTextContent('100%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in PDF' }));
    fireEvent.click(screen.getByRole('button', { name: /reset PDF zoom/ }));
    expect(screen.getByRole('button', { name: '100%, reset PDF zoom' })).toHaveTextContent('100%');

    renderHook(() => useExternalLinks());
    const invoke = vi.fn().mockResolvedValue(undefined);
    const win = window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } };
    const prev = win.__TAURI_INTERNALS__;
    win.__TAURI_INTERNALS__ = { invoke };
    try {
      fireEvent.click(screen.getByRole('link', { name: 'Open PDF in new tab' }));
      expect(invoke).toHaveBeenCalledWith('open_external_url', {
        url: 'http://127.0.0.1:8000/api/artifacts/art-err/pdf',
      });
    } finally {
      win.__TAURI_INTERNALS__ = prev;
    }

    // Non-/pdf URL bypasses Poppler and falls back to canvas cleanly
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200 }),
      ),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as unknown as CanvasRenderingContext2D,
    );
    rerender(
      <PdfPreview
        pdfUrl="http://127.0.0.1:8000/custom/preview.bin"
        pageCount={null}
        pageOverflow={false}
        isSinglePageStrategy={false}
        compileSuccess={true}
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('pdf-page-container')).toBeInTheDocument();
    });
  });
});
