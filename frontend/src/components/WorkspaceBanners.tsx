import { ClipboardList, CheckCircle2, FolderDown, FolderOpen, X } from 'lucide-react';
import type { DocumentArchiveCollection } from '../api/profileTypes';
import type { SaveDocumentResponse } from '../api/types';
import { listOf } from '../utils/listOf';
import { type LocalExportResult, localSaveText } from '../utils/localExport';
import { OpenFolderButton } from './ui/LocalSaveNotice';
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
  /** Opens the Career Database's Saved Documents at one of its sections. */
  onOpenSavedDocuments: (collection: DocumentArchiveCollection) => void;
  onOpenApplication: (id: string) => void;
}

const COLLECTIONS: { value: DocumentArchiveCollection; label: string }[] = [
  { value: 'resumes', label: 'Resumes & CVs' },
  { value: 'coverLetters', label: 'Cover Letters' },
];

const collectionOf = (slot: WorkspaceSlotKey): DocumentArchiveCollection =>
  slot === 'cover_letter' ? 'coverLetters' : 'resumes';

type SavedItem = BatchSaveSummary['items'][number];

const NOTICE_LINK_CLASS =
  'inline-flex cursor-pointer items-center gap-1 rounded font-semibold underline underline-offset-2 hover:opacity-80';

/** What was saved, a way to it in Saved Documents, and what stayed off the web. */
function SavedNotice({
  items,
  deployTriggered,
  deployProblem,
  onOpenSavedDocuments,
  onOpenApplication,
  testId,
}: {
  items: SavedItem[];
  deployTriggered: boolean;
  deployProblem?: string;
  onOpenSavedDocuments: (collection: DocumentArchiveCollection) => void;
  onOpenApplication: (id: string) => void;
  testId?: string;
}) {
  const kept = new Set(items.map((item) => collectionOf(item.slotKey)));
  const offline = items.filter((item) => !item.uploadedToCloudinary).map((item) => item.label);
  const application = items.find((item) => item.application)?.application;
  // One that was sent is not replaced in its application.
  const apart = items.filter((item) => item.application?.is_linked === false);
  const problem = items.find((item) => item.applicationProblem)?.applicationProblem;
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-success"
    >
      <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="cursor-text select-text font-medium">
        Saved {listOf(items.map((item) => item.label))} to Saved Documents.
      </span>
      {COLLECTIONS.filter(({ value }) => kept.has(value)).map(({ value, label }) => (
        <button
          key={value}
          type="button"
          onClick={() => onOpenSavedDocuments(value)}
          className={NOTICE_LINK_CLASS}
        >
          <FolderOpen aria-hidden="true" className="h-3.5 w-3.5" />
          Open {label}
        </button>
      ))}
      {application && (
        <button
          type="button"
          onClick={() => onOpenApplication(application.id)}
          className={NOTICE_LINK_CLASS}
        >
          <ClipboardList aria-hidden="true" className="h-3.5 w-3.5" />
          Open Application
        </button>
      )}
      {apart.length > 0 && (
        <span className="cursor-text select-text opacity-85">
          Its application keeps the one you sent: {listOf(apart.map((item) => item.label))}.
        </span>
      )}
      {problem && (
        <span className="cursor-text select-text text-warning">
          Not added to Applications. {problem}
        </span>
      )}
      {offline.length > 0 && (
        <span className="cursor-text select-text opacity-85">
          Not published online: {listOf(offline)}.
        </span>
      )}
      {deployTriggered && (
        <span className="cursor-text select-text rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold">
          Website update started
        </span>
      )}
      {deployProblem && (
        <span className="cursor-text select-text text-warning">
          The website was not updated. {deployProblem}
        </span>
      )}
    </div>
  );
}

export function WorkspaceBanners({
  activeSlot,
  batchSaveSummary,
  singleSaveResult,
  localExportSummary,
  onDismissLocalExport,
  onOpenSavedDocuments,
  onOpenApplication,
}: WorkspaceBannersProps) {
  return (
    <>
      {batchSaveSummary ? (
        <SavedNotice
          testId="batch-save-banner"
          items={batchSaveSummary.items}
          deployTriggered={batchSaveSummary.deployTriggered}
          deployProblem={batchSaveSummary.deployProblem}
          onOpenSavedDocuments={onOpenSavedDocuments}
          onOpenApplication={onOpenApplication}
        />
      ) : (
        singleSaveResult && (
          <SavedNotice
            items={[
              {
                slotKey: activeSlot,
                label: getSlotDisplayLabel(activeSlot),
                uploadedToCloudinary: singleSaveResult.uploaded_to_cloudinary,
                application: singleSaveResult.application,
                applicationProblem: singleSaveResult.application_problem,
              },
            ]}
            deployTriggered={singleSaveResult.portfolio_deploy_triggered}
            deployProblem={singleSaveResult.portfolio_deploy_problem}
            onOpenSavedDocuments={onOpenSavedDocuments}
            onOpenApplication={onOpenApplication}
          />
        )
      )}

      {localExportSummary && (
        <div
          role="status"
          data-testid="local-export-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-info"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <FolderDown aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="cursor-text select-text font-medium">
              {localSaveText(localExportSummary, 'PDFs')}
            </span>
            <OpenFolderButton result={localExportSummary} />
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
