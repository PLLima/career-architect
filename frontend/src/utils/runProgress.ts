import type { PipelineStatusEvent } from '../api/types';

/** Where a run is: what it is doing now, and what it has done. Times are in milliseconds. */
export interface RunProgress {
  step: number;
  stepCount: number;
  message: string;
  detail: string;
  startedAt: number;
  messageAt: number;
  finished: { message: string; milliseconds: number }[];
}

const withoutDots = (message: string) => message.replace(/\.+$/, '');

/** The progress after a status event; one that does not number its step changes nothing. */
export function advanceProgress(
  previous: RunProgress | null,
  status: PipelineStatusEvent,
  now: number,
): RunProgress | null {
  if (!status.step || !status.step_count) {
    return previous;
  }
  return {
    step: status.step,
    stepCount: status.step_count,
    message: status.message,
    detail: status.detail ?? '',
    startedAt: previous?.startedAt ?? now,
    messageAt: now,
    finished: previous
      ? [
          ...previous.finished,
          { message: withoutDots(previous.message), milliseconds: now - previous.messageAt },
        ]
      : [],
  };
}

/** "Step 3 of 9" */
export function stepLabel({ step, stepCount }: RunProgress): string {
  return `Step ${step} of ${stepCount}`;
}

/** "8 s" or "1 min 5 s" */
export function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
