import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AttachmentChipItem } from '../components/AttachmentChips';
import {
  IMPORT_DONE_DETAIL,
  IMPORT_EMPTY_DETAIL,
  type ContextImportHandlers,
  type ImportRetryReporter,
  useContextImportQueue,
} from './useContextImportQueue';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function textFile(name: string, body: string, type = 'text/plain'): File {
  const file = new File([body], name, { type });
  // jsdom's File has no text(); the queue reads text files through it.
  Object.defineProperty(file, 'text', { value: async () => body });
  return file;
}

const image = (name: string) => new File(['img'], name, { type: 'image/png' });
const pdf = (name: string) => new File(['%PDF-1.4'], name, { type: 'application/pdf' });

function makeHandlers(overrides: Partial<ContextImportHandlers> = {}): ContextImportHandlers {
  return {
    importImages: vi.fn(async () => true),
    importPdfFile: vi.fn(async () => true),
    importLocalImagePaths: vi.fn(async () => true),
    appendText: vi.fn(),
    ...overrides,
  };
}

const statusOf = (items: AttachmentChipItem[], name: string) =>
  items.find((item) => item.name === name);

describe('useContextImportQueue', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('imports text, PDFs and screenshot batches of five one after the other', async () => {
    const handlers = makeHandlers();
    const { result } = renderHook(() => useContextImportQueue(handlers));
    const shots = Array.from({ length: 7 }, (_, index) => image(`shot-${index}.png`));
    const zip = new File(['zip'], 'bundle.zip', { type: 'application/zip' });

    let rejected: File[] = [];
    act(() => {
      rejected = result.current.enqueueFiles([
        ...shots,
        textFile('notes.md', '  Hiring for the platform team.  ', ''),
        pdf('posting.pdf'),
        zip,
      ]);
    });
    expect(rejected).toEqual([zip]);
    expect(result.current.items).toHaveLength(9);
    expect(result.current.pending).toBe(true);
    expect(statusOf(result.current.items, 'notes.md')).toMatchObject({
      category: 'markdown',
    });

    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(handlers.appendText).toHaveBeenCalledWith('Hiring for the platform team.');
    expect(handlers.importPdfFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'posting.pdf' }));
    const batches = vi.mocked(handlers.importImages).mock.calls.map(([files]) =>
      files.map((file) => file.name),
    );
    expect(batches).toEqual([
      ['shot-0.png', 'shot-1.png', 'shot-2.png', 'shot-3.png', 'shot-4.png'],
      ['shot-5.png', 'shot-6.png'],
    ]);
    const textOrder = vi.mocked(handlers.appendText).mock.invocationCallOrder[0];
    const pdfOrder = vi.mocked(handlers.importPdfFile).mock.invocationCallOrder[0];
    const imageOrder = vi.mocked(handlers.importImages).mock.invocationCallOrder[0];
    expect(textOrder).toBeLessThan(pdfOrder);
    expect(pdfOrder).toBeLessThan(imageOrder);
    expect(
      result.current.items.every(
        (item) => item.status === 'done' && item.detail === IMPORT_DONE_DETAIL,
      ),
    ).toBe(true);
  });

  it('runs one request at a time and locks the chips of the running batch', async () => {
    const first = deferred<boolean>();
    const handlers = makeHandlers({
      importPdfFile: vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(true),
    });
    const { result } = renderHook(() => useContextImportQueue(handlers));

    act(() => {
      result.current.enqueueFiles([pdf('a.pdf'), pdf('b.pdf'), image('c.png'), image('d.png')]);
    });
    expect(statusOf(result.current.items, 'a.pdf')).toMatchObject({
      status: 'processing',
      removable: false,
    });
    expect(statusOf(result.current.items, 'b.pdf')?.status).toBe('queued');
    expect(handlers.importPdfFile).toHaveBeenCalledTimes(1);

    // Queued files can be removed before they run, even from an image batch.
    const removeByName = (name: string) =>
      act(() => {
        result.current.remove(statusOf(result.current.items, name)!.id);
      });
    removeByName('b.pdf');
    removeByName('c.png');
    expect(result.current.items.map((item) => item.name)).toEqual(['a.pdf', 'd.png']);

    await act(async () => {
      first.resolve(true);
    });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(handlers.importPdfFile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(handlers.importImages).mock.calls[0][0].map((file) => file.name)).toEqual([
      'd.png',
    ]);

    // Finished chips are dismissed in bulk; pending ones would stay.
    const slow = deferred<boolean>();
    vi.mocked(handlers.importImages).mockReturnValueOnce(slow.promise);
    act(() => {
      result.current.enqueueFiles([image('e.png')]);
    });
    act(() => {
      result.current.clearFinished();
    });
    expect(result.current.items.map((item) => item.name)).toEqual(['e.png']);
    await act(async () => {
      slow.resolve(true);
    });
    await waitFor(() => expect(result.current.pending).toBe(false));
  });

  it('shows failures, empty files and thrown errors, then tracks out-of-queue retries', async () => {
    let retryReport: ImportRetryReporter | undefined;
    const handlers = makeHandlers({
      importImages: vi.fn(async (_files: File[], report: ImportRetryReporter) => {
        retryReport = report;
        return false;
      }),
      importPdfFile: vi
        .fn()
        .mockRejectedValueOnce(new Error('Sidecar offline'))
        .mockRejectedValueOnce('boom'),
    });
    const { result } = renderHook(() => useContextImportQueue(handlers));

    act(() => {
      result.current.enqueueFiles([
        textFile('empty.txt', '   '),
        pdf('down.pdf'),
        pdf('weird.pdf'),
        image('cap.png'),
      ]);
    });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(handlers.appendText).not.toHaveBeenCalled();
    expect(statusOf(result.current.items, 'empty.txt')).toMatchObject({
      status: 'error',
      detail: IMPORT_EMPTY_DETAIL,
    });
    expect(statusOf(result.current.items, 'down.pdf')?.detail).toBe('Sidecar offline');
    expect(statusOf(result.current.items, 'weird.pdf')?.detail).toBe('Failed');
    expect(statusOf(result.current.items, 'cap.png')).toMatchObject({
      status: 'error',
      detail: 'Failed',
      removable: true,
    });

    // "Retry with Gemini Free Tier" runs outside the queue and reports back.
    act(() => retryReport?.('processing'));
    expect(result.current.pending).toBe(true);
    expect(statusOf(result.current.items, 'cap.png')?.removable).toBe(false);
    act(() => retryReport?.('done'));
    expect(statusOf(result.current.items, 'cap.png')).toMatchObject({
      status: 'done',
      detail: IMPORT_DONE_DETAIL,
    });
    act(() => retryReport?.('error'));
    expect(statusOf(result.current.items, 'cap.png')).toMatchObject({
      status: 'error',
      detail: undefined,
    });
  });

  it('queues pasted image paths and releases screenshot previews', async () => {
    const createObjectURL = vi.fn((file: Blob) => `blob:${(file as File).name}`);
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    try {
      const handlers = makeHandlers();
      const { result, unmount } = renderHook(() => useContextImportQueue(handlers));

      act(() => result.current.enqueueImagePaths([]));
      expect(result.current.items).toEqual([]);

      act(() => result.current.enqueueImagePaths(['/home/me/Pictures/offer.png']));
      expect(result.current.items[0]).toMatchObject({ name: 'offer.png', category: 'image' });
      await waitFor(() => expect(result.current.pending).toBe(false));
      expect(handlers.importLocalImagePaths).toHaveBeenCalledWith(
        ['/home/me/Pictures/offer.png'],
        expect.any(Function),
      );

      act(() => {
        result.current.enqueueFiles([image('one.png'), image('two.png')]);
      });
      expect(statusOf(result.current.items, 'one.png')).toMatchObject({
        previewUrl: 'blob:one.png',
      });
      await waitFor(() => expect(result.current.pending).toBe(false));

      act(() => result.current.remove(statusOf(result.current.items, 'one.png')!.id));
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:one.png');
      unmount();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:two.png');
    } finally {
      delete (URL as { createObjectURL?: unknown }).createObjectURL;
      delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
    }
  });
});
