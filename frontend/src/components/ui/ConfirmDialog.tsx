import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { primaryButtonClass, quietButtonClass } from './dialogButtons';
import { DialogFrame } from './DialogFrame';

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before an outward-facing action, such as publishing to GitHub. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <DialogFrame
      role="alertdialog"
      title={title}
      description={children}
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
