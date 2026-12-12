import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PdfPreview } from './PdfPreview';

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(() => ({
    destroy: vi.fn(async () => undefined),
    promise: Promise.resolve({
      numPages: 1,
      getPage: vi.fn(async () => ({
        getViewport: () => ({ width: 595, height: 842 }),
        render: () => ({ promise: Promise.resolve() }),
        getAnnotations: vi.fn(async () => []),
      })),
    }),
  })),
}));

describe('PdfPreview', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('clears stale rendered canvases when pdfUrl resets to null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        }),
      ),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {
        setTransform: vi.fn(),
      } as unknown as CanvasRenderingContext2D,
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
