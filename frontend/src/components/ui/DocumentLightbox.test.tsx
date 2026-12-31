import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessibilityProblems } from '../../test/axe';
import { DocumentLightbox } from './DocumentLightbox';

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
        <DocumentLightbox
          title="Quant CV"
          pageCount={pageCount}
          pdfUrl={pdfUrl}
          pageSrc={(page, dpi) => `http://127.0.0.1:8000/page-${page}.png?dpi=${dpi}`}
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

/** The pane that a page is moved in, with a size, which nothing has in these tests. */
function sizePane(sizes: Partial<Record<'clientWidth' | 'clientHeight' | 'scrollWidth' | 'scrollHeight', number>>) {
  const pane = screen.getByTestId('lightbox-pane');
  for (const [name, value] of Object.entries(sizes)) {
    Object.defineProperty(pane, name, { configurable: true, value });
  }
  return pane;
}

/** The picture of a page arrives, `width` dots wide. */
function loadPicture(width: number) {
  const image = screen.getByRole<HTMLImageElement>('img');
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width });
  fireEvent.load(image);
  return image;
}

const askedDpi = () => new URL(screen.getByRole<HTMLImageElement>('img').src).searchParams.get('dpi');

describe('DocumentLightbox', () => {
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
      'http://127.0.0.1:8000/page-2.png?dpi=115',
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
    const zoomIn = screen.getByRole('button', { name: 'Zoom in PDF' });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(zoomIn).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    opener.focus();
    await user.tab();
    expect(close).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('draws a page exactly as large as it shows it, and again after a zoom', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('devicePixelRatio', 1.5);
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    // 1.6 pixels for each point, with 1.5 dots for each pixel.
    expect(askedDpi()).toBe('173');
    // A page in US Letter is wider than one in A4.
    const image = loadPicture(1470);
    expect(image).toHaveClass('opacity-100');
    expect(image.parentElement).toHaveStyle({ width: '980px' });

    await user.click(screen.getByRole('button', { name: 'Zoom in PDF' }));
    expect(askedDpi()).toBe('199');
    // Until the new picture is there, the old one is stretched, and never gone.
    expect(image).toBe(screen.getByRole('img'));
    expect(image).toHaveClass('opacity-100');
    expect(parseFloat(image.parentElement?.style.width ?? '')).toBeCloseTo(1127.3, 1);

    // The service draws no more than 300 dots per inch.
    await user.keyboard('=+++++++++');
    expect(screen.getByRole('button', { name: '205%, reset PDF zoom' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom in PDF' })).toBeDisabled();
    expect(askedDpi()).toBe('300');
    await user.keyboard('0');
    expect(askedDpi()).toBe('173');
    await user.keyboard('-----{Control>}-{/Control}{Alt>}={/Alt}');
    expect(screen.getByRole('button', { name: '40%, reset PDF zoom' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom out PDF' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '40%, reset PDF zoom' }));
    expect(screen.getByRole('button', { name: '100%, reset PDF zoom' })).toBeInTheDocument();
  });

  it('is never wider than the window at first, and keeps its place when it is zoomed', async () => {
    const user = userEvent.setup();
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(627);
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    width.mockRestore();
    // The 595 points of A4 in as many pixels, next to the margins.
    expect(askedDpi()).toBe('72');
    expect(loadPicture(595).parentElement).toHaveStyle({ width: '595px' });

    const pane = sizePane({ clientHeight: 400, scrollHeight: 800, clientWidth: 627, scrollWidth: 827 });
    pane.scrollTop = 300;
    await user.click(screen.getByRole('button', { name: 'Zoom in PDF' }));
    expect([pane.scrollTop, pane.scrollLeft]).toEqual([300, 100]);
  });

  it('floors DPI when fitting a narrow pane so a 640 px window never scrolls sideways', async () => {
    const user = userEvent.setup();
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    width.mockRestore();
    // 640 - 32 = 608 px room -> 73.57 DPI floors to 73 instead of rounding up to 74 (612 px).
    expect(askedDpi()).toBe('73');
    const image = loadPicture(603);
    expect(parseFloat(image.parentElement?.style.width ?? '') + 32).toBeLessThanOrEqual(640);
    expect(screen.getByTestId('lightbox-pane')).toHaveAttribute('data-fitted-width', '640');
  });

  it('moves a page that is larger than the window, and turns it at its end', async () => {
    const user = userEvent.setup();
    render(<Harness pageCount={3} />);
    await user.click(screen.getByRole('button', { name: 'Enlarge' }));
    const pane = sizePane({ clientHeight: 500, scrollHeight: 900, clientWidth: 600, scrollWidth: 700 });
    const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      pane.scrollTop = top ?? 0;
    });
    Object.assign(pane, { scrollTo });

    await user.keyboard('{ArrowDown}');
    expect(pane.scrollTop).toBe(80);
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(pane.scrollTop).toBe(0);
    await user.keyboard('{PageDown}');
    expect(pane.scrollTop).toBe(450);
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    await user.keyboard('{PageDown}');
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(pane.scrollTop).toBe(0);

    // The same to the side, so that all of a zoomed page can be reached with the keyboard.
    await user.keyboard('{ArrowRight}');
    expect(pane.scrollLeft).toBe(80);
    pane.scrollLeft = 100;
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
    await user.keyboard('{Control>}{Home}{/Control}');
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
  });

  it('closes on a click beside the page, shows no page buttons for one page, and reports failures', async () => {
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
