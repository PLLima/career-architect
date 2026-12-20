import { describe, expect, it } from 'vitest';
import css from './index.css?raw';

/** The custom properties of one rule block, e.g. `:root` or `html.dark`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/g)].map(([, name, color]) => [name, color]),
  );
}

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number[], b: number[]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const over = (tint: string, surface: string, share: number) =>
  channels(tint).map((value, at) => value * share + channels(surface)[at] * (1 - share));

const SURFACES = ['surface-base', 'surface-panel', 'surface-elevated'];
const ACCENT = '#a52834';
// The badge backgrounds these texts sit on (Tailwind's 500 shades, at most 20%).
const TINTS = { danger: '#fb2c36', success: '#00bc7d', warning: '#fe9a00', info: '#00a6f4', 'accent-text': ACCENT };

describe.each([
  ['light', ':root'],
  ['dark', 'html.dark'],
])('%s theme', (_name, selector) => {
  const theme = tokens(selector);

  it('keeps every text readable on every surface (WCAG 1.4.3)', () => {
    const texts = ['text-primary', 'text-secondary', 'text-muted', ...Object.keys(TINTS)];
    for (const surface of SURFACES) {
      for (const text of texts) {
        const ratio = contrast(channels(theme[text]), channels(theme[surface]));
        expect(ratio, `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const [text, tint] of Object.entries(TINTS)) {
        const ratio = contrast(channels(theme[text]), over(tint, theme[surface], 0.2));
        expect(ratio, `${text} on its badge over ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('shows field borders and the focus ring on every surface (WCAG 1.4.11)', () => {
    for (const surface of SURFACES) {
      for (const line of ['border-control', 'accent-text']) {
        const ratio = contrast(channels(theme[line]), channels(theme[surface]));
        expect(ratio, `${line} on ${surface}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('theme', () => {
  it('reads the same with the system setting as with the dark class', () => {
    const media = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
    for (const [name, color] of Object.entries(tokens('html.dark'))) {
      expect(media.slice(0, media.indexOf('html.dark')), name).toContain(`--${name}: ${color};`);
    }
  });

  it('keeps white text readable on the accent color', () => {
    expect(css).toContain(`--color-accent: ${ACCENT};`);
    expect(contrast([255, 255, 255], channels(ACCENT))).toBeGreaterThanOrEqual(4.5);
    expect(contrast([255, 255, 255], channels('#be313f'))).toBeGreaterThanOrEqual(4.5);
  });
});
