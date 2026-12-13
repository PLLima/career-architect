import { describe, expect, it, vi } from 'vitest';
import {
  extractSafePdfLinks,
  isSafePdfLinkUrl,
  openViaTauriIfAvailable,
} from './pdfLinks';

describe('pdfLinks', () => {
  it('allows https, http, mailto, and tel URLs while rejecting unsafe schemes', () => {
    expect(isSafePdfLinkUrl('https://github.com/PLLima')).toBe(true);
    expect(isSafePdfLinkUrl('http://127.0.0.1:8000/api/artifacts/1/pdf')).toBe(true);
    expect(isSafePdfLinkUrl('mailto:contact@pllima.com')).toBe(true);
    expect(isSafePdfLinkUrl('tel:+330672434611')).toBe(true);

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
          url: 'mailto:contact@pllima.com',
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
        href: 'mailto:contact@pllima.com',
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
});
