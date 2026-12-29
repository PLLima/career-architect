import { History } from 'lucide-react';
import { useState } from 'react';
import { listOf } from '../utils/listOf';
import { longDay } from '../utils/localTime';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { DismissButton } from './ui/DismissButton';

const linkClass =
  'cursor-pointer rounded font-semibold underline underline-offset-2 hover:opacity-80';

const TEST_IDS = {
  'Document Studio': 'restored-studio',
  'Career Intake': 'restored-intake',
  Applications: 'unsaved-applications',
  'Job Digest': 'unsaved-digest',
  'Career Database': 'unsaved-database',
};

interface RestoredWorkNoticeProps {
  /**
   * What came back, as a sentence names it: "2 attachments", "the job details". For a form,
   * what its changes are to: "an application".
   */
  parts: readonly string[];
  /** The view that holds it. */
  place: keyof typeof TEST_IDS;
  /** It is a form somebody left without saving, which opens again with what was typed. */
  isForm?: boolean;
  /** What to do with it, when that is not plain to see. */
  hint?: string;
  /** When it goes by itself, if it does. */
  goesOn?: Date | null;
  /** What stays when the rest is discarded. */
  staying: string;
  /** Leave it out where the work is already on the screen. */
  onOpen?: () => void;
  onDiscard: () => void;
  onDismiss: () => void;
}

/** Says that unfinished work is still there: of an earlier session, or in a form. */
export function RestoredWorkNotice({
  parts,
  place,
  isForm = false,
  hint,
  goesOn,
  staying,
  onOpen,
  onDiscard,
  onDismiss,
}: RestoredWorkNoticeProps) {
  const [asking, setAsking] = useState(false);
  const work = isForm ? `your changes to ${listOf(parts)}` : listOf(parts);
  const isOne = parts.length === 1 && /^(?:1|the text of) /.test(work);
  return (
    <div
      role="status"
      data-testid={TEST_IDS[place]}
      className="flex shrink-0 items-start justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-info"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <History aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="min-w-0 cursor-text select-text font-medium">
          {work[0].toUpperCase() + work.slice(1)}{' '}
          {isForm
            ? 'are kept, but not saved yet.'
            : `from your last session ${isOne ? 'is' : 'are'} back${onOpen ? ` in ${place}` : ''}.`}{' '}
          {hint}
          {goesOn &&
            ` ${isOne ? 'It' : 'They'} will be deleted on ${longDay(goesOn)}, unless you change or ${
              isForm ? 'save' : 'publish'
            } ${isOne ? 'it' : 'them'} first.`}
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
