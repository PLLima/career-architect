import { History } from 'lucide-react';
import { useState } from 'react';
import { countOf } from '../utils/countOf';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { DismissButton } from './ui/DismissButton';

const linkClass =
  'cursor-pointer rounded font-semibold underline underline-offset-2 hover:opacity-80';

interface RestoredDocumentsNoticeProps {
  count: number;
  /** Leave it out where the documents are already on the screen. */
  onOpenStudio?: () => void;
  onDiscard: () => void;
  onDismiss: () => void;
}

/** Says that unpublished documents of an earlier session are back in the Studio. */
export function RestoredDocumentsNotice({
  count,
  onOpenStudio,
  onDiscard,
  onDismiss,
}: RestoredDocumentsNoticeProps) {
  const [asking, setAsking] = useState(false);
  const documents = countOf(count, 'unpublished document');
  return (
    <div
      role="status"
      data-testid="restored-documents"
      className="flex shrink-0 items-start justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-info"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <History aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="min-w-0 cursor-text select-text font-medium">
          {documents} from your last session {count === 1 ? 'is' : 'are'} back. Recompile{' '}
          {count === 1 ? 'it' : 'each one'} to preview or publish the PDF.
        </span>
        {onOpenStudio && (
          <button type="button" onClick={onOpenStudio} className={linkClass}>
            Open Document Studio
          </button>
        )}
        <button type="button" onClick={() => setAsking(true)} className={linkClass}>
          Discard
        </button>
      </div>
      <DismissButton
        label="Dismiss the notice about restored documents"
        onClick={onDismiss}
        className="opacity-70 hover:opacity-100"
      />
      {asking && (
        <ConfirmDialog
          title={`Discard ${documents}?`}
          confirmLabel="Discard"
          onConfirm={() => {
            setAsking(false);
            onDiscard();
          }}
          onCancel={() => setAsking(false)}
        >
          {count === 1 ? 'Its text' : 'Their text'} will be gone for good. Documents you have
          published stay in Saved Documents.
        </ConfirmDialog>
      )}
    </div>
  );
}
