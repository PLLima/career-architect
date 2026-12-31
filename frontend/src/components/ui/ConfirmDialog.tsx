import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { primaryButtonClass, quietButtonClass } from './dialogButtons';
import { DialogFrame } from './DialogFrame';

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  /** Why it did not work; the dialog stays open to try again. */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before an outward-facing action, such as publishing to GitHub. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <DialogFrame
      role="alertdialog"
      title={title}
      description={
        <>
          {children}
          {error && (
            <p role="alert" className="mt-2 text-danger">
              {error}
            </p>
          )}
        </>
      }
      onClose={onCancel}
      canClose={!busy}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onCancel} className={quietButtonClass}>
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className={primaryButtonClass}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </>
      }
    />
  );
}
