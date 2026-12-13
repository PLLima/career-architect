import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPopplerPageUrl } from '../utils/pdfLinks';
import { PdfPreview } from './PdfPreview';

const mockRender = vi.fn(() => ({ promise: Promise.resolve() }));
const mockGetAnnotations = vi.fn(async () => [] as unknown[]);

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(() => ({
    destroy: vi.fn(async () => undefined),
    promise: Promise.resolve({
      numPages: 1,
      getPage: vi.fn(async () => ({
        getViewport: () => ({
          width: 595,
          height: 842,
          convertToViewportRectangle: (rect: number[]) => rect,
        }),
        render: mockRender,
        getAnnotations: mockGetAnnotations,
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
});
