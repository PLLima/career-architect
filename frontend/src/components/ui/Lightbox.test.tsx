import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessibilityProblems } from '../../test/axe';
import { Lightbox } from './Lightbox';

const pdf = vi.hoisted(() => {
  const destroy = vi.fn(async () => undefined);
  const cancel = vi.fn();
  /** Writes each text item as a span, like pdf.js's text layer. */
  class TextLayer {
    private readonly source: { items: { str: string }[] };
    private readonly container: HTMLElement;
    constructor(options: { textContentSource: { items: { str: string }[] }; container: HTMLElement }) {
      this.source = options.textContentSource;
      this.container = options.container;
    }
    render() {
      for (const item of this.source.items) {
        const span = document.createElement('span');
        span.textContent = item.str;
        this.container.append(span);
      }
      return Promise.resolve();
    }
    cancel() {
      cancel();
    }
  }
  return { destroy, cancel, TextLayer };
});

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  TextLayer: pdf.TextLayer,
  getDocument: vi.fn(() => ({
    destroy: pdf.destroy,
    promise: Promise.resolve({
      numPages: 2,
      getPage: vi.fn(async (page: number) => ({
        getViewport: () => ({ width: 600, height: 840 }),
        getAnnotations: async () => [
          { subtype: 'Link', url: `https://example.com/${page}`, rect: [60, 756, 180, 714] },
        ],
        streamTextContent: () => ({ items: [{ str: `Text of page ${page}` }] }),
      })),
    }),
  })),
}));

function Harness({
  pageCount,
  pdfUrl,
  onClose,
}: {
  pageCount?: number;
  pdfUrl?: string;
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Enlarge
      </button>
      {open && (
        <Lightbox
          title="Quant CV"
          pageCount={pageCount}
          pdfUrl={pdfUrl}
          pageSrc={(page) => `http://127.0.0.1:8000/page-${page}.png`}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** Gives the picture a size, as a browser would once it is laid out. */
function sizeImage(image: HTMLElement, width: number) {
  Object.defineProperty(image, 'offsetWidth', { configurable: true, value: width });
  Object.defineProperty(image, 'offsetHeight', { configurable: true, value: width * 1.4 });
}

describe('Lightbox', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lays the text of each PDF page over its picture, to select and copy', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([0x25, 0x50])));
    vi.stubGlobal('fetch', fetchMock);
    const resized: ResizeObserverCallback[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resized.push(callback);
        }
        observe() {}
        disconnect() {
          disconnect();
        }
      },
    );
    const onClose = vi.fn();
    const { unmount } = render(
      <main>
        <Harness pageCount={2} pdfUrl="http://127.0.0.1:8000/cv/pdf" onClose={onClose} />
      </main>,
    );
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8000/cv/pdf', expect.anything());

    sizeImage(screen.getByRole('img'), 900);
    fireEvent.load(screen.getByRole('img'));
    const overlay = screen.getByTestId('pdf-text-overlay');
    expect(await screen.findByText('Text of page 1')).toBeInTheDocument();
    expect(overlay).toHaveStyle({ width: '900px', height: '1260px' });
    const layer = screen.getByTestId('pdf-text-layer');
    expect(layer.style.getPropertyValue('--total-scale-factor')).toBe('1.5');
    expect(await accessibilityProblems()).toEqual([]);

    // The text follows the picture when the window resizes.
    sizeImage(screen.getByRole('img'), 300);
    act(() => resized.at(-1)?.([], {} as ResizeObserver));
    expect(layer.style.getPropertyValue('--total-scale-factor')).toBe('0.5');

    // A selection dragged past the page leaves the lightbox open.
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Text of page 1',
    } as Selection);
    fireEvent.click(screen.getByTestId('lightbox-stage'));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.queryByText('Text of page 1')).not.toBeInTheDocument();
    sizeImage(screen.getByRole('img'), 600);
    fireEvent.load(screen.getByRole('img'));
    expect(await screen.findByText('Text of page 2')).toBeInTheDocument();
    // The PDF is fetched once for all its pages.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    unmount();
    expect(disconnect).toHaveBeenCalled();
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalled());
  });

  it('opens the links of each PDF page, also after another page was shown', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(new Uint8Array([0x25, 0x50]))),
    );
    render(<Harness pageCount={2} pdfUrl="http://127.0.0.1:8000/cv/pdf" />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    const show = async (page: number) => {
      sizeImage(screen.getByRole('img'), 600);
      fireEvent.load(screen.getByRole('img'));
      return screen.findByRole('link', { name: `Open https://example.com/${page}` });
    };
    const first = await show(1);
    // In shares of the page, so that it stays on its text at every size.
    expect(first).toHaveStyle({ left: '10%', top: '10%', width: '20%', height: '5%' });
    expect(await accessibilityProblems()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    const second = await show(2);
    expect(first).not.toBeInTheDocument();
    // The text above the link gets the click, and hands it on once.
    const opened = vi.fn((event: Event) => event.preventDefault());
    second.addEventListener('click', opened);
    const text = screen.getByTestId('pdf-text-layer');
    document.elementsFromPoint = () => [text, second];
    fireEvent.click(text);
    expect(opened).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Quant CV' })).toBeInTheDocument();
  });

  it('keeps showing the picture when the PDF cannot be read', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(null, { status: 404 })),
    );
    render(<Harness pdfUrl="http://127.0.0.1:8000/missing/pdf" />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    fireEvent.load(screen.getByRole('img'));

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.getByAltText('Quant CV')).toHaveClass('opacity-100');
    expect(screen.queryByTestId('pdf-text-layer')).not.toBeInTheDocument();
  });

  it('turns pages with buttons and keys, and stops at both ends', async () => {
    const user = userEvent.setup();
    render(<Harness pageCount={3} />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));

    expect(screen.getByRole('dialog', { name: 'Quant CV' })).toHaveClass('backdrop-blur-md');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByAltText('Quant CV, page 2 of 3')).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/page-2.png',
    );
    await user.keyboard('{End}{ArrowRight}');
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await user.keyboard('{PageUp}');
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    await user.keyboard('{ArrowLeft}{PageDown}{Home}a');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  });

  it('keeps focus inside and gives it back when Escape closes it', async () => {
    const user = userEvent.setup();
    render(<Harness pageCount={2} />);
    const opener = screen.getByRole('button', { name: 'Enlarge' });
    await user.click(opener);

    const close = screen.getByRole('button', { name: 'Close' });
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(next).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    opener.focus();
    await user.tab();
    expect(close).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes on a click beside the image, shows no page buttons for one image, and reports failures', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));

    const image = screen.getByAltText('Quant CV');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    fireEvent.load(image);
    expect(image).toHaveClass('opacity-100');
    await user.click(image);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.error(image);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    await user.click(screen.getByTestId('lightbox-stage'));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
