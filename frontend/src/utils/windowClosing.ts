/**
 * Closing the desktop window while work is under way (`src-tauri/src/closing.rs`):
 * the window then asks this page, and closes by itself if nothing answers.
 */
import { getTauriInvoke } from './tauriBridge';
import { listenToTauriEvents } from './tauriEvents';

function tellWindow(command: string, args?: Record<string, unknown>): void {
  void getTauriInvoke()?.(command, args).catch(() => undefined);
}

/** Called when the person wants to close the window while work is under way. */
export function listenToCloseRequests(onRequest: () => void): () => void {
  return listenToTauriEvents({ 'close-requested': onRequest });
}

/** Tell the window whether closing it now would interrupt something. */
export function reportUnfinishedWork(unfinished: boolean): void {
  tellWindow('set_unfinished_work', { unfinished });
}

/** Tell the window that the question is on the screen, so it waits for the answer. */
export function confirmQuestionShown(): void {
  tellWindow('close_question_shown');
}

/** Close the window. The background service still finishes what it is saving. */
export function closeWindow(): void {
  tellWindow('close_window');
}
