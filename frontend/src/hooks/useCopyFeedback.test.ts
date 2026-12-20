import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCopyFeedback } from './useCopyFeedback';

describe('useCopyFeedback with formatted text', () => {
  const write = vi.fn();
  const writeText = vi.fn();

  beforeEach(() => {
    write.mockReset().mockResolvedValue(undefined);
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write, writeText } });
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly parts: Record<string, Blob>) {}
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('copies the formatted version next to the plain one', async () => {
    const { result } = renderHook(() => useCopyFeedback());
    await act(async () => {
      expect(await result.current.copy('post', 'Hi', '<strong>Hi</strong>')).toBe(true);
    });
    const [[[item]]] = write.mock.calls;
    expect(Object.keys(item.parts)).toEqual(['text/plain', 'text/html']);
    expect(writeText).not.toHaveBeenCalled();
    expect(result.current.copiedKey).toBe('post');
  });

  it('falls back to plain text where formatted copies are refused', async () => {
    write.mockRejectedValue(new Error('denied'));
    const { result } = renderHook(() => useCopyFeedback());
    await act(async () => {
      expect(await result.current.copy('post', 'Hi', '<b>Hi</b>')).toBe(true);
    });
    expect(writeText).toHaveBeenCalledWith('Hi');
  });
});
