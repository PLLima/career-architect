import { FolderOpen } from 'lucide-react';
import { type LocalExportResult, openLocalFolderViaTauri } from '../../utils/localExport';
import { DismissButton } from './DismissButton';

interface LocalSaveNoticeProps {
  result: LocalExportResult | null;
  error: string | null;
  onDismiss: () => void;
}

function savedText({ mode, count, savedFiles, destinationDir }: LocalExportResult): string {
  const what = count === 1 ? (savedFiles[0] ?? 'the file') : `${count} files`;
  return mode === 'browser_download'
    ? `Downloading ${what}.`
    : `Saved ${what} to ${destinationDir}.`;
}

/** How the last save to a folder went, with a shortcut to that folder on the desktop. */
export function LocalSaveNotice({ result, error, onDismiss }: LocalSaveNoticeProps) {
  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start justify-between gap-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-danger"
      >
        <span className="cursor-text select-text">{error}</span>
        <DismissButton label="Dismiss save error" onClick={onDismiss} className="text-danger" />
      </div>
    );
  }
  if (!result) {
    return null;
  }
  return (
    <div
      role="status"
      className="flex items-start justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-info"
    >
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="cursor-text select-text font-medium">{savedText(result)}</span>
        {result.mode === 'tauri_folder' && (
          <button
            type="button"
            onClick={() => void openLocalFolderViaTauri(result.destinationDir)}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-sky-500/35 bg-surface-panel px-2 py-0.5 text-[11px] font-semibold text-text-primary hover:border-accent/50"
          >
            <FolderOpen aria-hidden="true" className="h-3 w-3" />
            Open Folder
          </button>
        )}
      </span>
      <DismissButton label="Dismiss save notice" onClick={onDismiss} className="text-info" />
    </div>
  );
}
