/**
 * File drops reported by the desktop window itself. On Linux the webview shows
 * that files are being dragged but does not reliably hand them to the page, so
 * the window reads their paths instead (`dragDropEnabled` in
 * `tauri.linux.conf.json`). Windows and macOS deliver real files to the page,
 * and no native event arrives there.
 */
import { listenToTauriEvents } from './tauriEvents';

export interface NativeFileDropHandlers {
  onEnter: () => void;
  onLeave: () => void;
  onDrop: (paths: string[]) => void;
}

/** Subscribe to the window's drag events; returns the unsubscribe function. */
export function listenToNativeFileDrops(handlers: NativeFileDropHandlers): () => void {
  return listenToTauriEvents<{ paths?: string[] }>({
    'tauri://drag-enter': handlers.onEnter,
    'tauri://drag-leave': handlers.onLeave,
    'tauri://drag-drop': (event) => handlers.onDrop(event.payload?.paths ?? []),
  });
}
