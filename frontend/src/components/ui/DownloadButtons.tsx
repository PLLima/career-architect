import { Download, Loader2 } from 'lucide-react';

interface DownloadButtonProps {
  /** What is downloaded, for the spoken name: "Download {subject}". */
  subject: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** The small download button of one file in a list or card. */
export function DownloadButton({ subject, busy, disabled, onClick }: DownloadButtonProps) {
  return (
    <button
      type="button"
      aria-label={`Download ${subject}`}
      title={`Download ${subject}`}
      disabled={disabled}
      onClick={onClick}
      className="cursor-pointer rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? (
        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Download aria-hidden="true" className="h-3.5 w-3.5" />
      )}
    </button>
  );
}

interface DownloadAllButtonProps {
  /** How many files the current tab, search and filters show. */
  count: number;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** Downloads every file the list shows now, on every page. */
export function DownloadAllButton({ count, busy, disabled, onClick }: DownloadAllButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || count === 0}
      onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? (
        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Download aria-hidden="true" className="h-3.5 w-3.5" />
      )}
      {busy ? 'Saving…' : `Download all shown (${count})`}
    </button>
  );
}
