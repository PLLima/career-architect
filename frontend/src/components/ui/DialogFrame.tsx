import { type LucideIcon, X } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { useDialog } from '../../hooks/useDialog';

interface DialogFrameProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  /** Called by Escape and the close button. */
  onClose: () => void;
  /** What Escape does instead, e.g. ask before dropping edits. */
  onEscape?: () => void;
  /** False while the dialog has to stay open, e.g. during a request. */
  canClose?: boolean;
  /** Name of the close button in the corner; leave it out for dialogs without one. */
  closeLabel?: string;
  /** `alertdialog` for a message that needs an answer. */
  role?: 'dialog' | 'alertdialog';
  widthClass?: string;
  /** Controls next to the close button. */
  headerExtra?: ReactNode;
  /** Buttons at the bottom. */
  footer?: ReactNode;
  testId?: string;
  children?: ReactNode;
}

/** A modal dialog over the dimmed app, with the keyboard behavior of `useDialog`. */
export function DialogFrame({
  title,
  description,
  icon: Icon,
  onClose,
  onEscape = onClose,
  canClose = true,
  closeLabel,
  role = 'dialog',
  widthClass = 'max-w-md',
  headerExtra,
  footer,
  testId,
  children,
}: DialogFrameProps) {
  const baseId = useId();
  const dialogRef = useDialog(onEscape, canClose);

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-labelledby={`${baseId}-title`}
        aria-describedby={description ? `${baseId}-description` : undefined}
        data-testid={testId}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl ${widthClass}`}
      >
        <div
          className={`flex items-start justify-between gap-3 px-5 py-4 ${
            children ? 'border-b border-border-subtle' : ''
          }`}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-1 basis-40 items-start gap-2.5">
              {Icon && (
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
              )}
              <div className="min-w-0">
                <h2
                  id={`${baseId}-title`}
                  className="cursor-text select-text text-sm font-semibold wrap-anywhere text-text-primary"
                >
                  {title}
                </h2>
                {description && (
                  <div
                    id={`${baseId}-description`}
                    className="mt-0.5 cursor-text select-text text-xs leading-relaxed text-text-muted"
                  >
                    {description}
                  </div>
                )}
              </div>
            </div>
            {headerExtra && <div className="flex shrink-0 items-center gap-2">{headerExtra}</div>}
          </div>
          {closeLabel && (
            <button
              type="button"
              aria-label={closeLabel}
              data-dialog-close=""
              onClick={onClose}
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-elevated hover:text-text-primary"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
        {children}
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle bg-surface-elevated/40 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
