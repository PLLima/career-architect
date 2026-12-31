import { type LucideIcon, Save } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { primaryButtonClass, secondaryButtonClass } from './dialogButtons';
import { DialogFrame } from './DialogFrame';

interface FormDialogProps {
  title: string;
  description?: ReactNode;
  headerExtra?: ReactNode;
  widthClass?: string;
  saveLabel: string;
  /** For a form whose button does something else first. */
  saveIcon?: LucideIcon;
  isSaving: boolean;
  /** What saving waits for, said next to the button. */
  waitsFor?: string;
  /** Why the last attempt to save failed. */
  error: string | null;
  /** Whether closing would drop something. */
  isChanged: boolean;
  onSave: () => void;
  onClose: () => void;
  testId?: string;
  children: ReactNode;
}

/** A form in a dialog. Fields with an error keep it from being sent (`useFieldError`). */
export function FormDialog({
  title,
  description,
  headerExtra,
  widthClass = 'max-w-3xl',
  saveLabel,
  saveIcon: SaveIcon = Save,
  isSaving,
  waitsFor,
  error,
  isChanged,
  onSave,
  onClose,
  testId,
  children,
}: FormDialogProps) {
  const formId = useId();
  const [isAsking, setAsking] = useState(false);
  const errorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // The form can be scrolled to its end, where it was saved.
    errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  return (
    <>
      <DialogFrame
        testId={testId}
        widthClass={widthClass}
        title={title}
        description={description}
        headerExtra={headerExtra}
        closeLabel="Close dialog"
        onClose={onClose}
        // Escape is easy to press by accident, so it asks before dropping edits.
        onEscape={() => (isChanged ? setAsking(true) : onClose())}
        canClose={!isSaving}
        footer={
          <>
            {waitsFor && (
              <span className="mr-auto cursor-text select-text text-[11px] text-text-muted">
                {waitsFor}
              </span>
            )}
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={isSaving || Boolean(waitsFor)}
              className={primaryButtonClass}
            >
              <SaveIcon aria-hidden="true" className="h-3.5 w-3.5" />
              {isSaving ? 'Saving...' : saveLabel}
            </button>
          </>
        }
      >
        <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"
        >
          {error && (
            <div
              ref={errorRef}
              role="alert"
              className="cursor-text select-text rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger"
            >
              {error}
            </div>
          )}
          {children}
        </form>
      </DialogFrame>
      {isAsking && (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard"
          onConfirm={onClose}
          onCancel={() => setAsking(false)}
        >
          Your changes have not been saved.
        </ConfirmDialog>
      )}
    </>
  );
}
