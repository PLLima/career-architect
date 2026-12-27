import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPopplerPageUrl,
  extractSafePdfLinks,
  followLinksUnderText,
  isSafePdfLinkUrl,
  openViaTauriIfAvailable,
} from './pdfLinks';

describe('pdfLinks', () => {
  it('allows https, http, mailto, and tel URLs while rejecting unsafe schemes', () => {
    expect(isSafePdfLinkUrl('https://github.com/PLLima')).toBe(true);
    expect(isSafePdfLinkUrl('http://127.0.0.1:8000/api/artifacts/1/pdf')).toBe(true);
    expect(isSafePdfLinkUrl('mailto:contact@ada.example')).toBe(true);
    expect(isSafePdfLinkUrl('tel:+33102030405')).toBe(true);

    expect(isSafePdfLinkUrl('javascript:alert(1)')).toBe(false);
    expect(isSafePdfLinkUrl('file:///etc/passwd')).toBe(false);
    expect(isSafePdfLinkUrl('data:text/html,hi')).toBe(false);
    expect(isSafePdfLinkUrl('https://example.com\nfoo')).toBe(false);
    expect(isSafePdfLinkUrl('')).toBe(false);
  });

  it('projects PDF Link annotations into CSS viewport rectangles and filters unsafe targets', () => {
    const viewport = {
      width: 600,
      height: 800,
      convertToViewportRectangle: ([x1, y1, x2, y2]: number[]) => [
        x1,
        800 - y2,
        x2,
        800 - y1,
      ],
    };

    const links = extractSafePdfLinks(
      [
        {
          subtype: 'Link',
          url: 'mailto:contact@ada.example',
          rect: [200, 740, 340, 756],
        },
        {
          subtype: 'Link',
          unsafeUrl: 'https://www.linkedin.com/in/pedro-lubaszewski',
          rect: [80, 720, 260, 734],
        },
        {
          subtype: 'Link',
          url: 'javascript:evil()',
          rect: [10, 10, 100, 30],
        },
        {
          subtype: 'Widget',
          url: 'https://ignored.example.com',
          rect: [10, 10, 100, 30],
        },
      ],
      viewport,
    );

    expect(links).toEqual([
      {
        href: 'mailto:contact@ada.example',
        left: 200,
        top: 44,
        width: 140,
        height: 16,
      },
      {
        href: 'https://www.linkedin.com/in/pedro-lubaszewski',
        left: 80,
        top: 66,
        width: 180,
        height: 14,
      },
    ]);
  });

  it('projects pdfjs-dist v6 link rects accurately using viewport.transform when convertToViewportRectangle is absent', () => {
    // Matches real pdfjs-dist v6 US Letter viewport at scale = 1.15
    const viewport = {
      width: 703.8,
      height: 910.8,
      scale: 1.15,
      transform: [1.15, 0, 0, -1.15, 0, 910.8],
    };

    const links = extractSafePdfLinks(
      [
        {
          subtype: 'Link',
          url: 'https://www.linkedin.com/in/pedro-lubaszewski',
          rect: [150, 725, 310, 738],
        },
      ],
      viewport,
    );

    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://www.linkedin.com/in/pedro-lubaszewski');
    expect(links[0].left).toBeCloseTo(172.5, 4);
    expect(links[0].top).toBeCloseTo(62.1, 4);
    expect(links[0].width).toBeCloseTo(184.0, 4);
    expect(links[0].height).toBeCloseTo(14.95, 4);
  });

  it('routes safe external links through Tauri open_external_url command when available', () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const win = window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: typeof invoke };
    };
    const previous = win.__TAURI_INTERNALS__;
    win.__TAURI_INTERNALS__ = { invoke };

    try {
      expect(openViaTauriIfAvailable('https://res.cloudinary.com/demo/raw/upload/a.pdf')).toBe(
        true,
      );
      expect(invoke).toHaveBeenCalledWith('open_external_url', {
        url: 'https://res.cloudinary.com/demo/raw/upload/a.pdf',
      });
      expect(openViaTauriIfAvailable('javascript:alert(1)')).toBe(false);
    } finally {
      win.__TAURI_INTERNALS__ = previous;
    }
  });

  it('covers fallback scale projection, bad annotations, Tauri invoke error fallback, and Poppler URLs', async () => {
    expect(isSafePdfLinkUrl(123)).toBe(false);

    // Fallback scale projection (no transform, no convertToViewportRectangle) + filtering bad rects & tiny boxes
    const links = extractSafePdfLinks(
      [
        null,
        { subtype: 'Link', url: 'https://ok.example', rect: [10, 20, 110, 40] },
        { subtype: 'Link', url: 'https://badrect.example', rect: [10, 20] },
        { subtype: 'Link', url: 'https://tiny.example', rect: [10, 20, 10.2, 20.2] },
      ],
      { width: 600, height: 800, scale: 2 },
    );
    expect(links).toEqual([
      { href: 'https://ok.example', left: 20, top: 720, width: 200, height: 40 },
    ]);

    // Tauri invoke rejection falls back to window.open; missing __TAURI_INTERNALS__ returns false
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const invokeFail = vi.fn().mockRejectedValue(new Error('tauri failed'));
    const win = window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: typeof invokeFail };
    };
    const prev = win.__TAURI_INTERNALS__;
    win.__TAURI_INTERNALS__ = { invoke: invokeFail };
    try {
      expect(openViaTauriIfAvailable('https://example.com')).toBe(true);
      await Promise.resolve();
      expect(openSpy).toHaveBeenCalledWith(
        'https://example.com',
        '_blank',
        'noopener,noreferrer',
      );
    } finally {
      win.__TAURI_INTERNALS__ = prev;
    }
    expect(openViaTauriIfAvailable('https://example.com')).toBe(false);

    // buildPopplerPageUrl valid, clamped DPI, non-/pdf path, and invalid URL
    expect(
      buildPopplerPageUrl('http://127.0.0.1:8000/api/artifacts/abc/pdf', 2, 500),
    ).toBe('http://127.0.0.1:8000/api/artifacts/abc/pages/2.png?dpi=300');
    expect(buildPopplerPageUrl('http://127.0.0.1:8000/api/health', 1, 150)).toBeNull();
    expect(buildPopplerPageUrl('http://[invalid', 1, 150)).toBeNull();
  });
});

describe('followLinksUnderText', () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
  });

  /** A page with a text, and a link that lies under it when `isUnder`. */
  function page(isUnder: boolean) {
    document.body.innerHTML =
      '<div><span>Example School</span><a href="https://school.example" title="https://school.example"></a></div>';
    const [host, text, link] = Array.from(document.querySelectorAll<HTMLElement>('div, span, a'));
    const followed = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener('click', followed);
    document.elementsFromPoint = () => (isUnder ? [text, link, host] : [text, host]);
    followLinksUnderText(host);
    return { host, text, link, followed };
  }

  it('opens the link under a text that is clicked, and only once when the link itself is', () => {
    const { text, link, followed } = page(true);
    fireEvent.click(text);
    expect(followed).toHaveBeenCalledTimes(1);
    fireEvent.click(link);
    expect(followed).toHaveBeenCalledTimes(2);
  });

  it('opens nothing when the click ends a selection, or when no link is there', () => {
    const selected = page(true);
    window.getSelection()?.selectAllChildren(selected.text);
    fireEvent.click(selected.text);
    expect(selected.followed).not.toHaveBeenCalled();

    window.getSelection()?.removeAllRanges();
    const without = page(false);
    fireEvent.click(without.text);
    expect(without.followed).not.toHaveBeenCalled();
  });

  it('marks the link under the mouse and says where it leads', () => {
    const { host, text, link } = page(true);
    fireEvent.mouseMove(text);
    expect(link).toHaveAttribute('data-pointed');
    expect(host).toHaveAttribute('title', 'https://school.example');
    fireEvent.mouseLeave(host);
    expect(link).not.toHaveAttribute('data-pointed');
    expect(host).toHaveAttribute('title', '');
  });
});
