import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeptCopy } from './useKeptCopy';

const KEY = 'kept-copy-test';

function Kept({ text }: { text: string }) {
  useKeptCopy(KEY, { text });
  return <p>{text}</p>;
}

describe('useKeptCopy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps what is on the screen when the app ends the moment it appears', async () => {
    // As in the real app, where React decides when effects run.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    const page = document.createElement('div');
    const root = createRoot(page);
    const shown = (text: string) =>
      new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (page.textContent === text) {
            observer.disconnect();
            window.dispatchEvent(new Event('pagehide'));
            resolve();
          }
        });
        observer.observe(page, { childList: true, characterData: true, subtree: true });
        root.render(<Kept text={text} />);
      });

    await shown('first');
    await shown('second');
    await shown('third');
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toMatchObject({ text: 'third' });
    root.unmount();
  });
});
