import { CheckCircle2, FolderDown, FolderOpen, X } from 'lucide-react';
import type { SaveDocumentResponse } from '../api/types';
import {
  type LocalExportResult,
  openLocalFolderViaTauri,
} from '../utils/localExport';
import { openViaTauriIfAvailable } from '../utils/pdfLinks';
import {
  type BatchSaveSummary,
  type WorkspaceSlotKey,
  getSlotDisplayLabel,
} from '../utils/workspaceState';

export interface WorkspaceBannersProps {
  activeSlot: WorkspaceSlotKey;
  batchSaveSummary: BatchSaveSummary | null;
  singleSaveResult: SaveDocumentResponse | null;
  localExportSummary: LocalExportResult | null;
  onDismissLocalExport: () => void;
}

export function WorkspaceBanners({
  activeSlot,
  batchSaveSummary,
  singleSaveResult,
  localExportSummary,
  onDismissLocalExport,
}: WorkspaceBannersProps) {
  return (
    <>
      {batchSaveSummary ? (
        <div
          role="status"
          data-testid="batch-save-banner"
          className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500 dark:text-emerald-400"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="cursor-text select-text font-medium">
            Saved{' '}
            {batchSaveSummary.items.length === 2
              ? `${batchSaveSummary.items[0].label} & ${batchSaveSummary.items[1].label}`
              : batchSaveSummary.items.map((item) => item.label).join(', ')}{' '}
            to MongoDB &amp; Cloudinary
          </span>
          {batchSaveSummary.items.map((item) =>
            item.uploadedToCloudinary ? (
              <a
                key={item.slotKey}
                href={item.pdfUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (openViaTauriIfAvailable(item.pdfUrl)) {
                    event.preventDefault();
                  }
                }}
                className="cursor-pointer underline hover:opacity-80"
              >
                Open {item.label} PDF
              </a>
            ) : (
              <span
                key={item.slotKey}
                className="cursor-text select-text opacity-85"
              >
                {item.label} ({item.recordId})
              </span>
            ),
          )}
          {batchSaveSummary.deployTriggered && (
            <span className="cursor-text select-text rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold">
              pllima.com deploy triggered
            </span>
          )}
        </div>
      ) : (
        singleSaveResult && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-3 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500 dark:text-emerald-400"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="cursor-text select-text">
              {getSlotDisplayLabel(activeSlot)} saved to MongoDB (
              {singleSaveResult.record_id})
            </span>
            {singleSaveResult.uploaded_to_cloudinary && (
              <a
                href={singleSaveResult.pdf_url}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (openViaTauriIfAvailable(singleSaveResult.pdf_url)) {
                    event.preventDefault();
                  }
                }}
                className="cursor-pointer underline hover:opacity-80"
              >
                Open Cloudinary PDF
              </a>
            )}
            {singleSaveResult.portfolio_deploy_triggered && (
              <span className="cursor-text select-text rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold">
                pllima.com deploy triggered
              </span>
            )}
          </div>
        )
      )}

      {localExportSummary && (
        <div
          role="status"
          data-testid="local-export-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-sky-700 dark:text-sky-300"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <FolderDown className="h-4 w-4 shrink-0" />
            <span className="cursor-text select-text font-medium">
              {localExportSummary.count > 1
                ? `Saved ${localExportSummary.count} PDFs locally to ${localExportSummary.destinationDir}`
                : `Saved ${localExportSummary.savedFiles[0] ?? 'PDF'} locally to ${localExportSummary.destinationDir}`}
            </span>
            {localExportSummary.mode === 'tauri_folder' && (
              <button
                type="button"
                onClick={() =>
                  void openLocalFolderViaTauri(localExportSummary.destinationDir)
                }
                className="inline-flex cursor-pointer select-none items-center gap-1 rounded border border-sky-500/35 bg-surface-panel px-2 py-0.5 text-[11px] font-semibold text-text-primary transition-colors hover:border-accent/50"
              >
                <FolderOpen className="h-3 w-3" />
                Open Folder
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss local export banner"
            onClick={onDismissLocalExport}
            className="inline-flex h-5 w-5 shrink-0 cursor-pointer select-none items-center justify-center rounded opacity-70 transition-opacity hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
