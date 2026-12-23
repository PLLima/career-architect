/**
 * Events of the desktop window, without the `@tauri-apps/api` package. In a
 * browser tab nothing is sent, so listening does nothing there.
 */
import { getTauriInvoke } from './tauriBridge';

export interface TauriEvent<T> {
  payload?: T | null;
}

type EventHandler<T> = (event: TauriEvent<T>) => void;

interface TauriEventWindow {
  __TAURI_INTERNALS__?: {
    transformCallback?: (callback: (event: TauriEvent<never>) => void) => number;
  };
  __TAURI_EVENT_PLUGIN_INTERNALS__?: {
    unregisterListener?: (event: string, eventId: number) => void;
  };
}

/** Listen to the named events; returns the unsubscribe function. */
export function listenToTauriEvents<T>(handlers: Record<string, EventHandler<T>>): () => void {
  const invoke = getTauriInvoke();
  const tauri = window as unknown as TauriEventWindow;
  const transformCallback = tauri.__TAURI_INTERNALS__?.transformCallback;
  if (!invoke || typeof transformCallback !== 'function') {
    return () => {};
  }

  let active = true;
  const subscriptions = Object.entries(handlers).map(([event, handle]) => ({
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
