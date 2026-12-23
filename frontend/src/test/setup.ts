import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';

// How long a test waits for something to appear. One second, the default, is too short for work
// of several steps (reading an attachment, then a whole run) while every suite runs at once.
configure({ asyncUtilTimeout: 10_000 });

// No test reaches a real server: the app's own backend may be running on this
// computer, and a call a test forgot to mock would read or change its data.
beforeEach(() => {
  // The app keeps unsaved work; no test starts with what another one left.
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input) => {
      throw new TypeError(`Tests make no network calls (${String(input)}).`);
    }),
  );
});

Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  configurable: true,
  value: vi.fn(() => ({
    setTransform: vi.fn(),
  })),
});

if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: function* empty() {
        // empty DOMRectList polyfill for CodeMirror in JSDOM
      },
    }) as DOMRectList;
}

if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
}

// Every browser reads a file this way; jsdom only has the older FileReader.
Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(this);
  });
};
Blob.prototype.text ??= async function text(this: Blob) {
  return new TextDecoder().decode(await this.arrayBuffer());
};
