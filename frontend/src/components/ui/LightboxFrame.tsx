import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialog } from '../../hooks/useDialog';
import { BAR_BUTTON } from './lightboxButtons';

interface LightboxFrameProps {
  /** Names the dialog, and is shown above what it enlarges. */
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Shows something over most of the window, with the app blurred behind it. It is closed with its
 * button or Escape, and the focus stays inside until then.
 */
export function LightboxFrame({ title, onClose, children }: LightboxFrameProps) {
  const dialogRef = useDialog(onClose);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="animate-lightbox-in fixed inset-0 z-[80] flex flex-col bg-black/65 backdrop-blur-md outline-none"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
        <p className="min-w-0 cursor-text select-text truncate text-sm font-semibold text-white">
          {title}
        </p>
        <button type="button" aria-label="Close" onClick={onClose} className={BAR_BUTTON}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {children}
    </div>,
    document.body,
  );
}
