/**
 * Minimal access to Tauri 2's IPC `invoke` without the `@tauri-apps/api`
 * package. Returns `null` in a regular browser tab (Vite dev server, tests).
 */
export type TauriInvoke = <T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
) => Promise<T>;

interface TauriInternalsLike {
  invoke?: TauriInvoke;
}

export function getTauriInvoke(): TauriInvoke | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const invoke = (window as Window & { __TAURI_INTERNALS__?: TauriInternalsLike })
    .__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}
