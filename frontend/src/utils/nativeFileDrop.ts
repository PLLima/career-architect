/**
 * File drops reported by the desktop window itself. On Linux the webview shows
 * that files are being dragged but does not reliably hand them to the page, so
 * the window reads their paths instead (`dragDropEnabled` in
 * `tauri.linux.conf.json`). Windows and macOS deliver real files to the page,
 * and no native event arrives there.
 */
import { getTauriInvoke } from './tauriBridge';

interface NativeDragEvent {
  payload?: { paths?: string[] } | null;
}

interface TauriEventWindow {
  __TAURI_INTERNALS__?: {
    transformCallback?: (callback: (event: NativeDragEvent) => void) => number;
  };
  __TAURI_EVENT_PLUGIN_INTERNALS__?: {
    unregisterListener?: (event: string, eventId: number) => void;
  };
}

export interface NativeFileDropHandlers {
  onEnter: () => void;
  onLeave: () => void;
  onDrop: (paths: string[]) => void;
}

/** Subscribe to the window's drag events; returns the unsubscribe function. */
export function listenToNativeFileDrops(handlers: NativeFileDropHandlers): () => void {
  const invoke = getTauriInvoke();
  const tauri = window as unknown as TauriEventWindow;
  const transformCallback = tauri.__TAURI_INTERNALS__?.transformCallback;
  if (!invoke || typeof transformCallback !== 'function') {
    return () => {};
  }

  let active = true;
  const events: Record<string, (event: NativeDragEvent) => void> = {
    'tauri://drag-enter': handlers.onEnter,
    'tauri://drag-leave': handlers.onLeave,
    'tauri://drag-drop': (event) => handlers.onDrop(event.payload?.paths ?? []),
  };
  const subscriptions = Object.entries(events).map(([event, handle]) => ({
    event,
    id: invoke<number>('plugin:event|listen', {
      event,
      target: { kind: 'Any' },
      handler: transformCallback((payload) => {
        if (active) {
          handle(payload);
        }
      }),
    }).catch(() => null),
  }));

  return () => {
    active = false;
    for (const { event, id } of subscriptions) {
      void id.then((eventId) => {
        if (eventId !== null) {
          tauri.__TAURI_EVENT_PLUGIN_INTERNALS__?.unregisterListener?.(event, eventId);
          return invoke('plugin:event|unlisten', { event, eventId });
        }
        return undefined;
      }).catch(() => undefined);
    }
  };
}
