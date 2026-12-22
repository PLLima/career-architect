import { getTauriInvoke } from './tauriBridge';

/**
 * The desktop app keeps its settings in a file in the user's settings folder;
 * a browser tab (development, tests) has no such folder.
 */
export function hasSettingsFolder(): boolean {
  return getTauriInvoke() !== null;
}

/** Show the folder of the settings file in the system's file manager. */
export async function openSettingsFolder(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Only the desktop app has a settings folder.');
  }
  try {
    await invoke('open_settings_folder');
  } catch (err) {
    // The shell rejects with the sentence to show.
    throw new Error(
      typeof err === 'string' && err ? err : 'The settings folder could not be opened.',
    );
  }
}

/**
 * Why the desktop app's background service is not running, in words for
 * people, or `null` when it does not know (or in a browser tab).
 */
export async function fetchBackendProblem(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return null;
  }
  try {
    return (await invoke<string | null>('backend_problem')) ?? null;
  } catch {
    return null;
  }
}
