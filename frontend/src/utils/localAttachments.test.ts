import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  basenameFromPath,
  canReadLocalPaths,
  extractLocalFilePaths,
  getAttachmentCategory,
  getAttachmentKind,
  getAttachmentMime,
  getTransferAttachments,
  isOpaquePaste,
  readDesktopClipboard,
  readLocalAttachmentPaths,
} from './localAttachments';

type TauriWindow = Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };

function mockTauriInvoke(impl: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  const invoke = vi.fn(impl);
  (window as TauriWindow).__TAURI_INTERNALS__ = { invoke };
  return invoke;
}

function transfer(data: {
  files?: File[];
  items?: { kind: string; type: string; getAsFile: () => File | null }[];
  text?: Record<string, string>;
}): DataTransfer {
  return {
    files: data.files ?? [],
    items: data.items ?? [],
    getData: (type: string) => data.text?.[type] ?? '',
  } as unknown as DataTransfer;
}

afterEach(() => {
  delete (window as TauriWindow).__TAURI_INTERNALS__;
});

describe('attachment classification', () => {
  it('classifies by MIME type first, then by extension', () => {
    expect(getAttachmentKind('shot', 'image/png')).toBe('image');
    expect(getAttachmentKind('scan.JPEG')).toBe('image');
    expect(getAttachmentKind('offer.bin', 'application/pdf')).toBe('pdf');
    expect(getAttachmentKind('README.md', '')).toBe('text');
    expect(getAttachmentKind('notes.markdown')).toBe('text');
    expect(getAttachmentKind('archive.zip', 'application/zip')).toBeNull();
    expect(getAttachmentKind('no-extension')).toBeNull();
    expect(getAttachmentMime('README.md')).toBe('text/markdown');
    expect(getAttachmentMime('photo.jpg')).toBe('image/jpeg');
    expect(getAttachmentMime('blob')).toBe('application/octet-stream');
  });

  it('separates Markdown, plain text and code for display while processing them as text', () => {
    expect(getAttachmentCategory('README.md')).toBe('markdown');
    expect(getAttachmentCategory('results.csv')).toBe('text');
    expect(getAttachmentCategory('notes', 'text/plain')).toBe('text');
    expect(getAttachmentCategory('draft', 'text/markdown')).toBe('markdown');
    // Browsers label .ts as an MPEG transport stream; the extension wins.
    expect(getAttachmentCategory('engine.ts', 'video/mp2t')).toBe('code');
    expect(getAttachmentCategory('config.YAML')).toBe('code');
    expect(getAttachmentKind('engine.ts', 'video/mp2t')).toBe('text');
    expect(getAttachmentKind('main.rs')).toBe('text');
    expect(getAttachmentMime('main.rs')).toBe('text/plain');
    expect(getAttachmentMime('cv.pdf')).toBe('application/pdf');
  });

  it('extracts basenames from POSIX and Windows paths', () => {
    expect(basenameFromPath('/home/ada/Downloads/README.md')).toBe('README.md');
    expect(basenameFromPath('C:\\Users\\Ada\\cv.pdf')).toBe('cv.pdf');
  });
});

describe('extractLocalFilePaths', () => {
  it('reads Nautilus/GNOME clipboard payloads and decodes file URIs', () => {
    expect(
      extractLocalFilePaths(
        'x-special/nautilus-clipboard\ncopy\nfile:///home/ada/Downloads/README.md\nfile:///home/ada/My%20CV.pdf\n',
      ),
    ).toEqual(['/home/ada/Downloads/README.md', '/home/ada/My CV.pdf']);
    expect(extractLocalFilePaths('x-special/gnome-copied-files\ncut\nfile:///tmp/a.png')).toEqual([
      '/tmp/a.png',
    ]);
  });

  it('reads text/uri-list (with comments), Windows URIs and quoted "Copy as path" values', () => {
    expect(extractLocalFilePaths('# dragged\r\nfile:///C:/Users/Ada/notes.txt\r\n')).toEqual([
      'C:/Users/Ada/notes.txt',
    ]);
    expect(extractLocalFilePaths('"C:\\Users\\Ada\\offer.pdf"')).toEqual(['C:\\Users\\Ada\\offer.pdf']);
    expect(extractLocalFilePaths('~/Desktop/spec.webp\n/Users/ada/cert.jpg')).toEqual([
      '~/Desktop/spec.webp',
      '/Users/ada/cert.jpg',
    ]);
    expect(extractLocalFilePaths('file://localhost/tmp/x.md')).toEqual(['/tmp/x.md']);
  });

  it('keeps ordinary text pastes as text', () => {
    expect(extractLocalFilePaths('')).toEqual([]);
    expect(extractLocalFilePaths('x-special/nautilus-clipboard\ncopy\n')).toEqual([]);
    expect(extractLocalFilePaths('I shipped /usr/bin tooling')).toEqual([]);
    expect(extractLocalFilePaths('/tmp/a.png\nand some prose')).toEqual([]);
    expect(extractLocalFilePaths('https://example.com/a.png')).toEqual([]);
    expect(extractLocalFilePaths('file://server/share/a.png')).toEqual([]);
    expect(extractLocalFilePaths('file://%E0%A4%A')).toEqual([]);
  });
});

describe('getTransferAttachments', () => {
  it('prefers real files, then clipboard items, then file paths', () => {
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    expect(getTransferAttachments(transfer({ files: [file] }))).toEqual({ files: [file], paths: [] });
    expect(
      getTransferAttachments(
        transfer({
          items: [
            { kind: 'string', type: 'text/plain', getAsFile: () => null },
            { kind: 'file', type: 'image/png', getAsFile: () => file },
            { kind: 'file', type: 'image/png', getAsFile: () => null },
          ],
        }),
      ),
    ).toEqual({ files: [file], paths: [] });
    expect(
      getTransferAttachments(transfer({ text: { 'text/uri-list': 'file:///tmp/a.pdf' } })),
    ).toEqual({ files: [], paths: ['/tmp/a.pdf'] });
    expect(getTransferAttachments(transfer({ text: { 'text/plain': 'hello' } }))).toEqual({
      files: [],
      paths: [],
    });
    expect(getTransferAttachments(null)).toEqual({ files: [], paths: [] });
  });

  it('falls back to the next format when one holds no usable paths', () => {
    // WebKitGTK can hand over a sanitized uri-list while plain text has the path.
    expect(
      getTransferAttachments(
        transfer({
          text: { 'text/uri-list': 'about:blank', 'text/plain': '/home/ada/My CV.pdf' },
        }),
      ),
    ).toEqual({ files: [], paths: ['/home/ada/My CV.pdf'] });
    // GNOME's own copied-files list: action line, then URIs (NULs stripped).
    expect(
      getTransferAttachments(
        transfer({
          text: { 'x-special/gnome-copied-files': 'copy\nfile:///tmp/a.md\0' },
        }),
      ),
    ).toEqual({ files: [], paths: ['/tmp/a.md'] });
    const throwing = {
      files: [],
      items: [],
      getData: (type: string) => {
        if (type !== 'text/plain') {
          throw new Error('unsupported format');
        }
        return 'file:///tmp/b.png';
      },
    } as unknown as DataTransfer;
    expect(getTransferAttachments(throwing)).toEqual({ files: [], paths: ['/tmp/b.png'] });
  });
});

describe('isOpaquePaste', () => {
  it('flags pastes with neither files nor text', () => {
    expect(isOpaquePaste(null)).toBe(false);
    expect(isOpaquePaste(transfer({}))).toBe(true);
    expect(isOpaquePaste(transfer({ text: { 'text/plain': '  ' } }))).toBe(true);
    expect(isOpaquePaste(transfer({ text: { 'text/plain': 'hi' } }))).toBe(false);
    expect(isOpaquePaste(transfer({ text: { 'text/html': '<img src=x>' } }))).toBe(false);
    expect(isOpaquePaste(transfer({ files: [new File(['x'], 'a.png')] }))).toBe(false);
    expect(
      isOpaquePaste(
        transfer({ items: [{ kind: 'file', type: 'image/png', getAsFile: () => null }] }),
      ),
    ).toBe(false);
  });
});

describe('readDesktopClipboard', () => {
  it('does nothing outside the desktop app', async () => {
    expect(await readDesktopClipboard()).toEqual({ files: [], errors: [] });
  });

  it('reads copied files first, then the copied image', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    let copied: string[] = ['/home/ada/notes.md'];
    let image = png;
    const invoke = mockTauriInvoke(async (cmd) => {
      if (cmd === 'read_clipboard_file_paths') {
        return copied;
      }
      if (cmd === 'read_clipboard_image') {
        return image;
      }
      return new TextEncoder().encode('# Notes').buffer;
    });

    const fromFiles = await readDesktopClipboard();
    expect(fromFiles.files.map((file) => file.name)).toEqual(['notes.md']);
    expect(invoke).not.toHaveBeenCalledWith('read_clipboard_image');

    copied = [];
    const fromImage = await readDesktopClipboard();
    expect(fromImage.errors).toEqual([]);
    expect(fromImage.files[0].name).toMatch(/^pasted-image-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.png$/);
    expect(fromImage.files[0].type).toBe('image/png');
    expect(fromImage.files[0].size).toBe(4);

    image = new ArrayBuffer(0);
    expect((await readDesktopClipboard()).errors).toEqual([
      'The clipboard has no image or files to attach.',
    ]);
  });

  it('reports clipboard read failures', async () => {
    mockTauriInvoke(async () => {
      throw 'The copied image is larger than the 20 MB paste limit';
    });
    expect((await readDesktopClipboard()).errors).toEqual([
      'Could not read the clipboard: The copied image is larger than the 20 MB paste limit',
    ]);
    mockTauriInvoke(async () => {
      throw new Error('GTK clipboard unavailable');
    });
    expect((await readDesktopClipboard()).errors[0]).toMatch(/GTK clipboard unavailable/);
  });
});

describe('readLocalAttachmentPaths', () => {
  it('explains that path reads need the desktop app', async () => {
    expect(canReadLocalPaths()).toBe(false);
    const result = await readLocalAttachmentPaths(['/tmp/a.pdf']);
    expect(result.files).toEqual([]);
    expect(result.errors[0]).toMatch(/desktop app/i);
  });

  it('reads supported files through the Tauri command and reports failures', async () => {
    const invoke = mockTauriInvoke(async (_cmd, args) => {
      if (args?.path === '/tmp/missing.md') {
        throw 'File not found: No such file';
      }
      if (args?.path === '/tmp/broken.txt') {
        throw new Error('Permission denied');
      }
      return new TextEncoder().encode('# Notes').buffer;
    });
    expect(canReadLocalPaths()).toBe(true);

    const result = await readLocalAttachmentPaths([
      '/home/ada/README.md',
      '/tmp/archive.zip',
      '/tmp/missing.md',
      '/tmp/broken.txt',
    ]);

    expect(invoke).toHaveBeenCalledWith('read_local_attachment', { path: '/home/ada/README.md' });
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(result.files).toHaveLength(1);
    expect(result.files[0].name).toBe('README.md');
    expect(result.files[0].type).toBe('text/markdown');
    expect(result.files[0].size).toBe('# Notes'.length);
    expect(result.errors).toEqual([
      expect.stringMatching(/Unsupported file 'archive.zip'/),
      "Could not read 'missing.md': File not found: No such file",
      "Could not read 'broken.txt': Permission denied",
    ]);
  });
});
