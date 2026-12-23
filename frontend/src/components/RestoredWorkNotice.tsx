import { History } from 'lucide-react';
import { useState } from 'react';
import { listOf } from '../utils/listOf';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { DismissButton } from './ui/DismissButton';

const linkClass =
  'cursor-pointer rounded font-semibold underline underline-offset-2 hover:opacity-80';

interface RestoredWorkNoticeProps {
  /** What came back, as a sentence names it: "2 attachments", "the job details". */
  parts: readonly string[];
  /** The view that holds it. */
  place: 'Document Studio' | 'Career Intake';
  /** What to do with it, when that is not plain to see. */
  hint?: string;
  /** What stays when the rest is discarded. */
  staying: string;
  /** Leave it out where the work is already on the screen. */
  onOpen?: () => void;
  onDiscard: () => void;
  onDismiss: () => void;
}

/** Says that unfinished work of an earlier session is back. */
export function RestoredWorkNotice({
  parts,
  place,
  hint,
  staying,
  onOpen,
  onDiscard,
  onDismiss,
}: RestoredWorkNoticeProps) {
  const [asking, setAsking] = useState(false);
  const work = listOf(parts);
  const isOne = parts.length === 1 && work.startsWith('1 ');
  return (
    <div
      role="status"
      data-testid={place === 'Career Intake' ? 'restored-intake' : 'restored-studio'}
      className="flex shrink-0 items-start justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-info"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <History aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="min-w-0 cursor-text select-text font-medium">
          {work[0].toUpperCase() + work.slice(1)} from your last session {isOne ? 'is' : 'are'} back
          {onOpen && ` in ${place}`}. {hint}
        </span>
        {onOpen && (
          <button type="button" onClick={onOpen} className={linkClass}>
            Open {place}
          </button>
        )}
        <button
          type="button"
          aria-label={onOpen && `Discard what is back in ${place}`}
          onClick={() => setAsking(true)}
          className={linkClass}
        >
          Discard
        </button>
      </div>
      <DismissButton
        label={`Dismiss the notice about ${place}`}
        onClick={onDismiss}
        className="opacity-70 hover:opacity-100"
      />
      {asking && (
        <ConfirmDialog
          title={`Discard ${work}?`}
          confirmLabel="Discard"
          onConfirm={() => {
            setAsking(false);
            onDiscard();
          }}
          onCancel={() => setAsking(false)}
        >
          {isOne ? 'It' : 'They'} will be gone for good. {staying}
        </ConfirmDialog>
      )}
    </div>
  );
}
