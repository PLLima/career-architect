import { Undo2 } from 'lucide-react';
import { type ReactNode, type Ref, useId } from 'react';
import type { FoundJob } from '../../api/digestTypes';
import { ActionButton } from './ActionButton';

/** A job that was put aside a moment ago: one line, so that a slip can be undone here. */
export function PutAsideJob({
  job,
  isBusy,
  undoRef,
  onUndo,
  children,
}: {
  job: FoundJob;
  isBusy: boolean;
  undoRef: Ref<HTMLButtonElement>;
  onUndo: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-dashed border-border-subtle px-3.5 py-2.5 text-xs text-text-muted"
    >
      <p className="min-w-0 cursor-text select-text wrap-anywhere">
        <span id={titleId} className="font-medium text-text-secondary">
          {job.shown_title}
        </span>
        {job.shown_company && `, ${job.shown_company}`}: marked as not for you.
      </p>
      <ActionButton
        ref={undoRef}
        icon={Undo2}
        describedBy={titleId}
        isOff={isBusy}
        onClick={onUndo}
      >
        Undo
      </ActionButton>
      {children}
    </article>
  );
}
