import { describe, expect, it, vi } from 'vitest';
import {
  extractLocalImagePathsFromText,
  fileToDataUrl,
  isImageFile,
  isPdfFile,
} from './fileEncoding';

describe('fileEncoding utilities', () => {
  it('detects image and PDF files by MIME type or extension', () => {
    expect(isImageFile(new File(['x'], 'shot.bin', { type: 'image/png' }))).toBe(true);
    expect(isImageFile(new File(['x'], 'shot.webp', { type: '' }))).toBe(true);
    expect(isImageFile(new File(['x'], 'notes.txt', { type: 'text/plain' }))).toBe(false);

    expect(isPdfFile(new File(['x'], 'doc.bin', { type: 'application/pdf' }))).toBe(true);
    expect(isPdfFile(new File(['x'], 'brochure.PDF', { type: '' }))).toBe(true);
    expect(isPdfFile(new File(['x'], 'notes.md', { type: 'text/markdown' }))).toBe(false);
  });

  it('extracts valid local image paths and rejects prose or unsupported extensions', () => {
    expect(extractLocalImagePathsFromText('   \n# comment\n')).toEqual([]);
    expect(
      extractLocalImagePathsFromText(
        '"/tmp/job.png"\nfile:///home/user/offer.jpg\n~/Desktop/spec.webp\nC:\\shots\\jd.jpeg',
      ),
    ).toEqual([
      '/tmp/job.png',
      'file:///home/user/offer.jpg',
      '~/Desktop/spec.webp',
      'C:\\shots\\jd.jpeg',
    ]);
    expect(extractLocalImagePathsFromText('/tmp/job.png\nplain prose')).toEqual([]);
    expect(extractLocalImagePathsFromText('/tmp/resume.pdf')).toEqual([]);
  });

  it('converts files to base64 data URLs and surfaces FileReader errors cleanly', async () => {
    const file = new File(['hello'], 'test.png', { type: 'image/png' });
    const dataUrl = await fileToDataUrl(file);
    expect(dataUrl).toMatch(/^data:image\/png;base64,/);

    // Non-string result branch
    const OrigFileReader = globalThis.FileReader;
    class NonStringReader {
      public result: unknown = new ArrayBuffer(4);
      public onload: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      public readAsDataURL() {
        this.onload?.();
      }
    }
    vi.stubGlobal('FileReader', NonStringReader);
    await expect(fileToDataUrl(file)).rejects.toThrow(/Unable to read image file/);

    // onerror branch
    class FailingReader {
      public result: unknown = null;
      public onload: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      public readAsDataURL() {
        this.onerror?.();
      }
    }
    vi.stubGlobal('FileReader', FailingReader);
    await expect(fileToDataUrl(file)).rejects.toThrow(/Failed to read image file/);

    vi.stubGlobal('FileReader', OrigFileReader);
  });
});
