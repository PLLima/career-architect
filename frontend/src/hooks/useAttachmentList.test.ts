import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isAttachmentPending,
  needsProcessing,
  toAttachmentChip,
  useAttachmentList,
} from './useAttachmentList';

type TauriWindow = Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };

afterEach(() => {
  delete (window as TauriWindow).__TAURI_INTERNALS__;
  vi.unstubAllGlobals();
});

const png = (name = 'shot.png') => new File(['png'], name, { type: 'image/png' });
const md = (name = 'notes.md') => new File(['# Notes'], name, { type: 'text/markdown' });

describe('useAttachmentList', () => {
  it('attaches files immediately with image previews and enforces limits', () => {
    const createObjectURL = vi.fn(() => 'blob:preview');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const { result, unmount } = renderHook(() =>
      useAttachmentList({ maxImages: 1, maxDocuments: 1 }),
    );

    let errors: string[] = [];
    act(() => {
      errors = result.current.addFiles([
        png(),
        png('second.png'),
        md(),
        new File(['zip'], 'bundle.zip', { type: 'application/zip' }),
        new File(['x'], '', { type: 'image/png' }),
      ]);
    });
    expect(errors).toEqual([
      "Skipped 'second.png': attach up to 1 images and 1 documents.",
      expect.stringMatching(/Unsupported file 'bundle.zip'/),
      "Skipped 'pasted-image.png': attach up to 1 images and 1 documents.",
    ]);
    const [image, note] = result.current.items;
    expect(image).toMatchObject({ name: 'shot.png', kind: 'image', phase: 'attached' });
    expect(image.previewUrl).toBe('blob:preview');
    expect(note).toMatchObject({ name: 'notes.md', category: 'markdown', previewUrl: undefined });
    expect(needsProcessing(image)).toBe(true);
    expect(isAttachmentPending(image)).toBe(false);

    act(() => {
      expect(result.current.addFiles([new File(['t'], '', { type: 'text/plain' })])).toHaveLength(1);
      expect(result.current.addFiles([])).toEqual([]);
    });

    act(() => result.current.remove(image.id));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    act(() => {
      result.current.addFiles([png('third.png')]);
    });
    act(() => result.current.clear());
    expect(result.current.items).toEqual([]);
    act(() => {
      result.current.addFiles([png('fourth.png')]);
    });
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
  });

  it('reads desktop paths in the background and retries failed reads', async () => {
    let fail = true;
    const invoke = vi.fn(async () => {
      if (fail) {
        throw 'File not found';
      }
      return new TextEncoder().encode('# Notes').buffer;
    });
    (window as TauriWindow).__TAURI_INTERNALS__ = { invoke };
    const { result } = renderHook(() => useAttachmentList());

    let errors: string[] = [];
    act(() => {
      errors = result.current.addPaths(['/home/ada/notes.md', '/home/ada/archive.zip']);
    });
    expect(errors).toEqual([expect.stringMatching(/Unsupported file 'archive.zip'/)]);
    expect(result.current.items[0]).toMatchObject({ phase: 'attaching', path: '/home/ada/notes.md' });
    expect(isAttachmentPending(result.current.items[0])).toBe(true);

    await waitFor(() => expect(result.current.items[0].phase).toBe('error'));
    const failed = result.current.items[0];
    expect(failed).toMatchObject({ attachFailed: true, error: "Could not read 'notes.md': File not found" });
    expect(needsProcessing(failed)).toBe(false);
    expect(toAttachmentChip(failed)).toMatchObject({ status: 'error', detail: failed.error });

    fail = false;
    act(() => result.current.retry(failed.id));
    expect(result.current.items[0].phase).toBe('attaching');
    await waitFor(() => expect(result.current.items[0].phase).toBe('attached'));
    expect(result.current.items[0].file?.name).toBe('notes.md');
    expect(result.current.items[0].size).toBe(7);

    // Retrying something that did not fail, or an unknown id, does nothing.
    act(() => result.current.retry(result.current.items[0].id));
    act(() => result.current.retry('missing'));
    expect(result.current.items[0].phase).toBe('attached');
    act(() => {
      expect(result.current.addPaths([])).toEqual([]);
    });
  });

  it('reports path reads outside the desktop app and keeps sidecar image paths', async () => {
    const { result } = renderHook(() => useAttachmentList());
    act(() => {
      result.current.addPaths(['/tmp/offer.png']);
    });
    await waitFor(() => expect(result.current.items[0].phase).toBe('error'));
    expect(result.current.items[0].error).toMatch(/desktop app/);

    act(() => result.current.addSidecarImagePaths(['/tmp/a.png', 'C:\\shots\\b.jpg']));
    expect(result.current.items.slice(1)).toEqual([
      expect.objectContaining({ name: 'a.png', sidecarPath: '/tmp/a.png', phase: 'attached' }),
      expect.objectContaining({ name: 'b.jpg', sidecarPath: 'C:\\shots\\b.jpg', kind: 'image' }),
    ]);
  });

  it('re-queues batch mates when one of them is removed and retries processing errors', () => {
    const { result } = renderHook(() => useAttachmentList());
    act(() => {
      result.current.addFiles([png('a.png'), png('b.png'), md()]);
    });
    const [a, b, note] = result.current.items;
    act(() => {
      result.current.patch([a.id], { phase: 'processed', batchId: a.id, result: 'context' });
      result.current.patch([b.id], { phase: 'processed', batchId: a.id, result: '' });
      result.current.patch([note.id], { phase: 'error', error: 'No text found' });
    });
    expect(result.current.getItems()[2].phase).toBe('error');
    expect(needsProcessing(result.current.items[2])).toBe(true);
    expect(toAttachmentChip(result.current.items[0])).toMatchObject({
      status: 'processed',
      removable: true,
    });

    act(() => result.current.remove(a.id));
    expect(result.current.items[0]).toMatchObject({
      id: b.id,
      phase: 'attached',
      batchId: undefined,
      result: undefined,
    });

    act(() => result.current.retry(note.id));
    expect(result.current.items[1]).toMatchObject({ phase: 'attached', error: undefined });
    act(() => result.current.patch([note.id], { phase: 'processing' }));
    expect(toAttachmentChip(result.current.items[1]).removable).toBe(false);
  });
});
