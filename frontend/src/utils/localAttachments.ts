/**
 * Turn pasted or dropped content into attachment `File`s on every desktop:
 * real files from the clipboard/drag data when the webview provides them
 * (screenshots, Windows Explorer, macOS Finder), and otherwise file paths or
 * `file://` URIs that Linux file managers put on the clipboard (Nautilus'
 * `x-special/nautilus-clipboard`, `text/uri-list`, KDE/Dolphin, "Copy as
 * path"), read through the desktop app's `read_local_attachment` command.
 * Pastes the webview cannot see at all (Linux screenshots) are read from the
 * system clipboard by the desktop app (`readDesktopClipboard`).
 */
import { localIsoTime } from './localTime';
import { getTauriInvoke } from './tauriBridge';

/** How the file is processed: vision/OCR, PDF text extraction, or UTF-8 text. */
export type AttachmentKind = 'image' | 'pdf' | 'text';
/** How the file is shown to the user (icon, badge, preview). */
export type AttachmentCategory = 'image' | 'pdf' | 'markdown' | 'code' | 'text';

const IMAGE_MIMES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
const MARKDOWN_EXTENSIONS = ['md', 'markdown'];
const TEXT_EXTENSIONS = ['txt', 'rst', 'csv', 'log'];
// Mirrors the sidecar's `_ALLOWED_TEXT_EXTENSIONS` and the desktop
// `LOCAL_ATTACHMENT_EXTENSIONS`.
const CODE_EXTENSIONS = [
  'json', 'yaml', 'yml', 'toml', 'xml', 'html', 'css', 'tex', 'py', 'js', 'jsx', 'ts',
  'tsx', 'java', 'kt', 'c', 'h', 'cpp', 'cc', 'hpp', 'cs', 'go', 'rs', 'rb', 'php',
  'swift', 'scala', 'sh', 'sql', 'r', 'lua', 'dart', 'vue', 'svelte',
];

const EXTENSION_CATEGORIES: Record<string, AttachmentCategory> = {
  ...Object.fromEntries(Object.keys(IMAGE_MIMES).map((ext) => [ext, 'image'])),
  pdf: 'pdf',
  ...Object.fromEntries(MARKDOWN_EXTENSIONS.map((ext) => [ext, 'markdown'])),
  ...Object.fromEntries(TEXT_EXTENSIONS.map((ext) => [ext, 'text'])),
  ...Object.fromEntries(CODE_EXTENSIONS.map((ext) => [ext, 'code'])),
};

const MIME_CATEGORIES: Record<string, AttachmentCategory> = {
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
  'application/pdf': 'pdf',
  'text/markdown': 'markdown',
  'text/plain': 'text',
};

/** Human-readable list of supported attachment types for error messages. */
export const SUPPORTED_ATTACHMENTS_HINT =
  'images (PNG, JPEG, WebP), PDFs, Markdown/text, or code files';

/** Clipboard/drag formats that can carry file lists, most specific first. */
const FILE_LIST_FORMATS = ['text/uri-list', 'x-special/gnome-copied-files', 'text/plain'];

const FILE_MANAGER_HEADER_RE = /^x-special\/(?:nautilus|gnome)-(?:clipboard|copied-files)$/i;
const ABSOLUTE_PATH_RE = /^(?:\/|~[\\/]|[A-Za-z]:[\\/])/;

export function getFileExtension(name: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
}

export function basenameFromPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** Display category from the file extension, falling back to the MIME type. */
export function getAttachmentCategory(name: string, mime = ''): AttachmentCategory | null {
  return (
    EXTENSION_CATEGORIES[getFileExtension(name)] ?? MIME_CATEGORIES[mime.toLowerCase()] ?? null
  );
}

/** Processing kind; `null` for unsupported files. */
export function getAttachmentKind(name: string, mime = ''): AttachmentKind | null {
  const category = getAttachmentCategory(name, mime);
  if (category === 'image' || category === 'pdf') {
    return category;
  }
  return category ? 'text' : null;
}

export function getAttachmentMime(name: string): string {
  const ext = getFileExtension(name);
  if (IMAGE_MIMES[ext]) {
    return IMAGE_MIMES[ext];
  }
  const category = EXTENSION_CATEGORIES[ext];
  if (category === 'pdf') {
    return 'application/pdf';
  }
  if (category === 'markdown') {
    return 'text/markdown';
  }
  return category ? 'text/plain' : 'application/octet-stream';
}

function fileUriToPath(uri: string): string | null {
  try {
    const url = new URL(uri);
    if (url.protocol !== 'file:' || (url.host && url.host !== 'localhost')) {
      return null;
    }
    const decoded = decodeURIComponent(url.pathname);
    // file:///C:/Users/... -> C:/Users/...
    return /^\/[A-Za-z]:\//.test(decoded) ? decoded.slice(1) : decoded;
  } catch {
    return null;
  }
}

/**
 * Extract local file paths from clipboard/drag text. Returns an empty list
 * unless *every* meaningful line is a local path or `file://` URI, so pasting
 * ordinary prose that merely mentions a path still pastes as text.
 */
export function extractLocalFilePaths(text: string): string[] {
  const lines = text
    .replace(/\0/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  if (lines.length > 0 && FILE_MANAGER_HEADER_RE.test(lines[0])) {
    lines.shift();
  }
  // Nautilus/GNOME lists start with the action ("copy" or "cut").
  if (lines.length > 1 && /^(?:copy|cut)$/i.test(lines[0])) {
    lines.shift();
  }
  if (lines.length === 0) {
    return [];
  }
  const paths: string[] = [];
  for (const line of lines) {
    const unquoted = line.replace(/^(['"])(.*)\1$/, '$2');
    const path = /^file:/i.test(unquoted) ? fileUriToPath(unquoted) : unquoted;
    if (!path || !ABSOLUTE_PATH_RE.test(path)) {
      return [];
    }
    paths.push(path);
  }
  return paths;
}

/**
 * Synchronously inspect a paste/drop payload so callers can decide whether to
 * `preventDefault()` before reading anything asynchronously.
 */
export function getTransferAttachments(data: DataTransfer | null): {
  files: File[];
  paths: string[];
} {
  if (!data) {
    return { files: [], paths: [] };
  }
  let files = Array.from(data.files ?? []);
  if (files.length === 0) {
    files = Array.from(data.items ?? [])
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
  }
  if (files.length > 0) {
    return { files, paths: [] };
  }
  // Each format is tried on its own: an unusable `text/uri-list` (WebKitGTK
  // may hand over an empty or sanitized one) must not hide the paths that
  // the file manager also put in GNOME's list or in plain text.
  for (const format of FILE_LIST_FORMATS) {
    const paths = extractLocalFilePaths(safeGetData(data, format));
    if (paths.length > 0) {
      return { files: [], paths };
    }
  }
  return { files: [], paths: [] };
}

function safeGetData(data: DataTransfer, format: string): string {
  try {
    return data.getData(format) ?? '';
  } catch {
    return '';
  }
}

/**
 * Whether a paste carries nothing the webview can read: no files and no
 * text. On Linux that is what a PrintScreen image or files copied without a
 * text form look like, so the desktop app reads the system clipboard instead.
 */
export function isOpaquePaste(data: DataTransfer | null): boolean {
  if (!data) {
    return false;
  }
  if ((data.files?.length ?? 0) > 0 || Array.from(data.items ?? []).some((i) => i.kind === 'file')) {
    return false;
  }
  return !['text/plain', 'text/html', 'text/uri-list'].some((format) =>
    safeGetData(data, format).trim(),
  );
}

/**
 * Read what the system clipboard holds when the webview could not see it:
 * copied files (read through `read_local_attachment`) or an image, saved as
 * a PNG named after the paste time. Desktop app only.
 */
export async function readDesktopClipboard(): Promise<{ files: File[]; errors: string[] }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { files: [], errors: [] };
  }
  try {
    const paths = await invoke<string[]>('read_clipboard_file_paths');
    if (paths.length > 0) {
      return await readLocalAttachmentPaths(paths);
    }
    const png = await invoke<ArrayBuffer>('read_clipboard_image');
    if (png.byteLength === 0) {
      return { files: [], errors: ['The clipboard has no image or files to attach.'] };
    }
    const stamp = localIsoTime().replace(/[:T]/g, '-');
    return {
      files: [new File([png], `pasted-image-${stamp}.png`, { type: 'image/png' })],
      errors: [],
    };
  } catch (err) {
    return {
      files: [],
      errors: [`Could not read the clipboard: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
}

/** Whether pasted/dropped file paths can be read (desktop app only). */
export function canReadLocalPaths(): boolean {
  return getTauriInvoke() !== null;
}

/**
 * Read local files by path through the desktop app. Unsupported, missing or
 * oversized files are reported in `errors` instead of throwing.
 */
export async function readLocalAttachmentPaths(
  paths: string[],
): Promise<{ files: File[]; errors: string[] }> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return {
      files: [],
      errors: ['Attaching files by path works in the Career Architect desktop app.'],
    };
  }
  const files: File[] = [];
  const errors: string[] = [];
  for (const path of paths) {
    const name = basenameFromPath(path);
    if (!getAttachmentKind(name)) {
      errors.push(`Unsupported file '${name}'. Attach ${SUPPORTED_ATTACHMENTS_HINT}.`);
      continue;
    }
    try {
      const bytes = await invoke<ArrayBuffer>('read_local_attachment', { path });
      files.push(new File([bytes], name, { type: getAttachmentMime(name) }));
    } catch (err) {
      errors.push(`Could not read '${name}': ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { files, errors };
}
