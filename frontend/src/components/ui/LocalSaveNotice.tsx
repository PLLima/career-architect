import { FolderDown, FolderOpen } from 'lucide-react';
import {
  type LocalExportResult,
  localSaveText,
  openLocalFolderViaTauri,
} from '../../utils/localExport';
import { DismissButton } from './DismissButton';
import { TONES } from './tones';

interface LocalSaveNoticeProps {
  result: LocalExportResult | null;
  error: string | null;
  onDismiss: () => void;
}

/** Opens the folder a desktop save went to; nothing for browser downloads. */
export function OpenFolderButton({ result }: { result: LocalExportResult }) {
  if (result.mode !== 'tauri_folder') {
    return null;
  }
  return (
    <button
      type="button"
      onClick={() => void openLocalFolderViaTauri(result.destinationDir)}
      className="inline-flex cursor-pointer items-center gap-1 rounded border border-border-subtle bg-surface-panel px-2 py-0.5 text-[11px] font-semibold text-text-primary hover:border-accent/50"
    >
      <FolderOpen aria-hidden="true" className="h-3 w-3" />
      Open Folder
    </button>
  );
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
      className={`flex items-start gap-2 rounded-xl border px-4 py-2.5 text-xs ${TONES.neutral.pill}`}
    >
      <FolderDown aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="min-w-0 cursor-text select-text font-medium">{localSaveText(result)}</span>
        <OpenFolderButton result={result} />
      </span>
      <DismissButton label="Dismiss save notice" onClick={onDismiss} />
    </div>
  );
}
