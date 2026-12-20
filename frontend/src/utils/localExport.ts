import type { StudioApiClient } from '../api/client';
import type { ArchivedDocument, ManagedMediaAsset } from '../api/profileTypes';
import type { ExportLocalPdfResponse } from '../api/types';
import { getTauriInvoke } from './tauriBridge';

export interface LocalPdfExportItem {
  artifactId: string;
  filename: string;
  label: string;
}

export interface LocalExportResult {
  mode: 'tauri_folder' | 'browser_folder' | 'browser_download';
  destinationDir: string;
  savedFiles: string[];
  count: number;
  labels: string[];
}

interface FileSystemWritableLike {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  createWritable: () => Promise<FileSystemWritableLike>;
}

interface FileSystemDirectoryHandleLike {
  name: string;
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<FileSystemFileHandleLike>;
}

type WindowWithExporters = Window & {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandleLike>;
};

function isTauriDesktopRuntime(): boolean {
  return getTauriInvoke() !== null;
}

async function pickLocalFolderViaTauri(
  title: string,
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return null;
  }
  const selected = await invoke<string | null>('pick_local_folder', { title });
  return typeof selected === 'string' && selected.trim()
    ? selected.trim()
    : null;
}

export async function openLocalFolderViaTauri(
  folderPath: string,
): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke || !folderPath.trim()) {
    return false;
  }
  try {
    await invoke('open_local_folder', { path: folderPath });
    return true;
  } catch {
    return false;
  }
}

export function extractPdfFilename(
  pdfPath: string | null | undefined,
  fallbackLabel: string,
): string {
  const base = pdfPath?.split(/[\\/]/).pop()?.trim();
  if (base && base.toLowerCase().endsWith('.pdf')) {
    return base;
  }
  const safeSlug = fallbackLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${safeSlug || 'document'}.pdf`;
}

/** One file to save: its name, and where its bytes are read or downloaded. */
interface LocalFile {
  filename: string;
  label: string;
  /** Read and written into a folder picked in the browser. */
  fetchUrl: string;
  /** Opened as a download when no folder can be picked. */
  downloadUrl: string;
}

/** A name not yet taken in the folder, so no file is ever replaced. */
async function freeName(folder: FileSystemDirectoryHandleLike, filename: string): Promise<string> {
  const dot = filename.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [filename.slice(0, dot), filename.slice(dot)] : [filename, ''];
  for (let attempt = 1; attempt < 1000; attempt += 1) {
    const candidate = attempt === 1 ? filename : `${stem} (${attempt})${ext}`;
    try {
      await folder.getFileHandle(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error(`The chosen folder already has too many copies of ${filename}.`);
}

const isAbort = (err: unknown) =>
  (err instanceof DOMException || err instanceof Error) && err.name === 'AbortError';

/**
 * Save files into a folder the user picks; `null` when the picker is cancelled.
 *
 * - Tauri 2 desktop (Linux, macOS, Windows): the native folder dialog
 *   (`pick_local_folder`), then `saveToFolder` has the backend copy the files.
 * - Browser with the File System Access API: `showDirectoryPicker`, then each
 *   file is fetched and written under a name not yet taken.
 * - Other browsers: one download per file.
 */
async function saveFilesLocally({
  files,
  title,
  saveToFolder,
}: {
  files: LocalFile[];
  title: string;
  /** Desktop: the backend copies the files into `folder`. */
  saveToFolder: (folder: string) => Promise<ExportLocalPdfResponse>;
}): Promise<LocalExportResult | null> {
  if (files.length === 0) {
    return null;
  }
  const labels = files.map((file) => file.label);

  if (isTauriDesktopRuntime()) {
    const folder = await pickLocalFolderViaTauri(title);
    if (!folder) {
      return null;
    }
    const res = await saveToFolder(folder);
    return {
      mode: 'tauri_folder',
      destinationDir: res.destination_dir,
      savedFiles: res.saved_files,
      count: res.count,
      labels,
    };
  }

  const win = typeof window !== 'undefined' ? (window as WindowWithExporters) : null;
  if (win && typeof win.showDirectoryPicker === 'function') {
    let dirHandle: FileSystemDirectoryHandleLike;
    try {
      dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
    } catch (err) {
      if (isAbort(err)) {
        return null;
      }
      throw err;
    }

    const savedFiles: string[] = [];
    for (const file of files) {
      const response = await fetch(file.fetchUrl);
      if (!response.ok) {
        throw new Error(`Unable to fetch ${file.filename} (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      const name = await freeName(dirHandle, file.filename);
      const fileHandle = await dirHandle.getFileHandle(name, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      savedFiles.push(name);
    }

    return {
      mode: 'browser_folder',
      destinationDir: dirHandle.name,
      savedFiles,
      count: savedFiles.length,
      labels,
    };
  }

  const savedFiles: string[] = [];
  for (const file of files) {
    const anchor = document.createElement('a');
    anchor.href = file.downloadUrl;
    anchor.download = file.filename;
    anchor.rel = 'noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    savedFiles.push(file.filename);
  }

  return {
    mode: 'browser_download',
    destinationDir: 'Downloads',
    savedFiles,
    count: savedFiles.length,
    labels,
  };
}

/** Save one or more compiled PDFs of the Studio to a folder the user picks. */
export function exportArtifactsLocally({
  items,
  api,
  title,
}: {
  items: LocalPdfExportItem[];
  api: StudioApiClient;
  title: string;
}): Promise<LocalExportResult | null> {
  return saveFilesLocally({
    files: items.map((item) => ({
      filename: item.filename,
      label: item.label,
      fetchUrl: api.getArtifactPdfUrl(item.artifactId),
      downloadUrl: api.getArtifactPdfUrl(item.artifactId, true),
    })),
    title,
    saveToFolder: (folder) =>
      api.exportArtifactsToFolder({
        artifact_ids: items.map((item) => item.artifactId),
        destination_dir: folder,
      }),
  });
}

/** A saved document's file name, as the backend names it. */
function archivedPdfFilename(doc: ArchivedDocument): string {
  const slug = (text: string, fallback: string) =>
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback;
  const kind = doc.collection === 'resumes' ? 'resume' : 'cover-letter';
  return `${slug(doc.target_role, 'document')}_${slug(doc.target_language, 'en')}_${kind}.pdf`;
}

/** What a save did, e.g. "Saved 3 files to /home/me/Documents." */
export function localSaveText(
  { mode, count, savedFiles, destinationDir }: LocalExportResult,
  plural = 'files',
): string {
  const what = count === 1 ? (savedFiles[0] ?? 'the file') : `${count} ${plural}`;
  return mode === 'browser_download'
    ? `Downloading ${what}.`
    : `Saved ${what} to ${destinationDir}.`;
}

/** Whether a saved document has a PDF to download. */
export const hasArchivedPdf = (doc: ArchivedDocument): boolean =>
  Boolean(doc.pdf_url || doc.has_latex);

/** Save saved resumes and cover letters to a folder the user picks. */
export function saveArchivedDocuments(
  api: StudioApiClient,
  docs: ArchivedDocument[],
): Promise<LocalExportResult | null> {
  return saveFilesLocally({
    files: docs.map((doc) => ({
      filename: archivedPdfFilename(doc),
      label: doc.target_role || 'Untitled Document',
      fetchUrl: api.getArchivedDocumentPdfUrl(doc.collection, doc.id),
      downloadUrl: api.getArchivedDocumentPdfUrl(doc.collection, doc.id, true),
    })),
    title: docs.length === 1 ? 'Save the document' : `Save ${docs.length} documents`,
    saveToFolder: (folder) =>
      api.saveArchivedDocumentsToFolder({
        items: docs.map((doc) => ({ collection: doc.collection, doc_id: doc.id })),
        destination_dir: folder,
      }),
  });
}

/** Save the profile photo, its light copy or the signature to a folder the user picks. */
export function saveMediaFiles(
  api: StudioApiClient,
  assets: ManagedMediaAsset[],
): Promise<LocalExportResult | null> {
  return saveFilesLocally({
    files: assets.map((asset) => ({
      filename: asset.local_filename,
      label: asset.local_filename,
      fetchUrl: api.getLocalMediaUrl(asset.local_filename),
      downloadUrl: api.getLocalMediaUrl(asset.local_filename, false, 0, true),
    })),
    title: assets.length === 1 ? 'Save the file' : `Save ${assets.length} files`,
    saveToFolder: (folder) =>
      api.saveMediaToFolder({
        filenames: assets.map((asset) => asset.local_filename),
        destination_dir: folder,
      }),
  });
}
