import type { StudioApiClient } from '../api/client';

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

interface TauriInternalsLike {
  invoke?: <T = unknown>(
    cmd: string,
    args?: Record<string, unknown>,
  ) => Promise<T>;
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
  __TAURI_INTERNALS__?: TauriInternalsLike;
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandleLike>;
};

function getTauriInvoke(): TauriInternalsLike['invoke'] | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const invoke = (window as WindowWithExporters).__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

export function isTauriDesktopRuntime(): boolean {
  return getTauriInvoke() !== null;
}

export async function pickLocalFolderViaTauri(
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

/**
 * Save one or more compiled PDFs to a user-selected local folder.
 *
 * - Tauri 2 Desktop (Linux/macOS/Windows): opens the native OS folder dialog via
 *   `pick_local_folder` and copies verified PDFs directly via FastAPI's
 *   `POST /api/artifacts/export-local`.
 * - Browser (Chromium File System Access API): opens `showDirectoryPicker` and
 *   writes fetched PDF blobs straight into the chosen directory.
 * - Browser fallback: triggers native file download(s) using canonical PDF names.
 *
 * Returns `null` when the user cancels the folder picker dialog.
 */
export async function exportArtifactsLocally({
  items,
  api,
  title,
}: {
  items: LocalPdfExportItem[];
  api: StudioApiClient;
  title: string;
}): Promise<LocalExportResult | null> {
  if (items.length === 0) {
    return null;
  }

  const labels = items.map((item) => item.label);

  if (isTauriDesktopRuntime()) {
    const folder = await pickLocalFolderViaTauri(title);
    if (!folder) {
      return null;
    }
    const res = await api.exportArtifactsToFolder({
      artifact_ids: items.map((item) => item.artifactId),
      destination_dir: folder,
    });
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
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        return null;
      }
      throw err;
    }

    const savedFiles: string[] = [];
    for (const item of items) {
      const response = await fetch(api.getArtifactPdfUrl(item.artifactId));
      if (!response.ok) {
        throw new Error(`Unable to fetch ${item.filename} (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      const fileHandle = await dirHandle.getFileHandle(item.filename, {
        create: true,
      });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      savedFiles.push(item.filename);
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
  for (const item of items) {
    const anchor = document.createElement('a');
    anchor.href = api.getArtifactPdfUrl(item.artifactId, true);
    anchor.download = item.filename;
    anchor.rel = 'noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    savedFiles.push(item.filename);
  }

  return {
    mode: 'browser_download',
    destinationDir: 'Downloads',
    savedFiles,
    count: savedFiles.length,
    labels,
  };
}
