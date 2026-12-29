import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type RunningTask, type WorkKind, useRunningWork } from '../utils/runningWork';
import { getTauriInvoke } from '../utils/tauriBridge';
import {
  closeWindow,
  confirmQuestionShown,
  listenToCloseRequests,
  reportUnfinishedWork,
} from '../utils/windowClosing';
import { primaryButtonClass, quietButtonClass, secondaryButtonClass } from './ui/dialogButtons';
import { DialogFrame } from './ui/DialogFrame';

/** One step often starts the next, so the window waits this long after the last one. */
export const QUIET_BEFORE_CLOSING_MS = 1000;

function consequence(tasks: readonly RunningTask[]): string {
  const has = (kind: WorkKind) => tasks.some((task) => task.kind === kind);
  const later = 'you can go on with the look for jobs another time';
  const others =
    has('save') && has('run')
      ? 'what is being saved is still finished, but the unfinished text is lost'
      : has('run')
        ? 'the unfinished text is lost'
        : 'what is being saved is still finished in the background';
  if (!has('look')) {
    return `If you stop now, ${others}.`;
  }
  return has('save') || has('run')
    ? `If you stop now, ${others}. Afterward, ${later}.`
    : `If you stop now, ${later}. What was found so far is kept.`;
}

/**
 * Asks before the window closes over work under way. Outside the desktop app
 * the browser asks with its own words.
 */
export function CloseGuard() {
  const tasks = useRunningWork();
  const working = tasks.length > 0;
  const [answer, setAnswer] = useState<'none' | 'asking' | 'closing-when-finished'>('none');

  useEffect(() => {
    if (!working) {
      return undefined;
    }
    reportUnfinishedWork(true);
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    if (!getTauriInvoke()) {
      window.addEventListener('beforeunload', ask);
    }
    return () => {
      reportUnfinishedWork(false);
      window.removeEventListener('beforeunload', ask);
    };
  }, [working]);

  useEffect(
    () =>
      listenToCloseRequests(() => {
        confirmQuestionShown();
        setAnswer((current) => (current === 'none' ? 'asking' : current));
      }),
    [],
  );

  useEffect(() => {
    if (answer === 'none' || working) {
      return undefined;
    }
    const timer = setTimeout(() => {
      if (answer === 'closing-when-finished') {
        closeWindow();
      } else {
        // It finished while the question was open: nothing is left to ask about.
        setAnswer('none');
      }
    }, QUIET_BEFORE_CLOSING_MS);
    return () => clearTimeout(timer);
  }, [answer, working]);

  if (answer === 'none') {
    return null;
  }

  const waiting = answer === 'closing-when-finished';
  const keepOpen = () => setAnswer('none');
  return (
    <DialogFrame
      role="alertdialog"
      title={waiting ? 'Closing when finished' : 'Close while work is under way?'}
      description={
        waiting
          ? 'Career Architect closes by itself as soon as this is finished.'
          : consequence(tasks)
      }
      onClose={keepOpen}
      footer={
        <>
          <button type="button" onClick={keepOpen} className={quietButtonClass}>
            Keep it open
          </button>
          <button type="button" onClick={closeWindow} className={secondaryButtonClass}>
            Stop and close
          </button>
          {!waiting && (
            <button
              type="button"
              onClick={() => setAnswer('closing-when-finished')}
              className={primaryButtonClass}
            >
              Close when finished
            </button>
          )}
        </>
      }
    >
      <ul
        aria-label="Work under way"
        aria-live="polite"
        className="min-h-0 space-y-1.5 overflow-y-auto px-5 py-4 text-xs text-text-primary"
      >
        {tasks.length === 0 && <li>Everything is finished.</li>}
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center gap-2">
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
            {task.label}
          </li>
        ))}
      </ul>
    </DialogFrame>
  );
}
