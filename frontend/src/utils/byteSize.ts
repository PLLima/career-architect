/**
 * Human-readable byte sizes using SI (decimal) units — `kB` = 1,000 bytes and
 * `MB` = 1,000,000 bytes — matching GNOME Files, KDE Dolphin, and macOS Finder
 * so sizes shown in the app agree with what the user sees in their file manager.
 */
export function formatByteSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  if (bytes < 1_000) {
    return `${bytes} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1_000).toFixed(1)} kB`;
  }
  if (bytes < 1_000_000_000) {
    return `${(bytes / 1_000_000).toFixed(2)} MB`;
  }
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

/** Exact byte count with locale-independent thousands separators. */
export function formatExactBytes(bytes: number): string {
  return `${Math.round(bytes).toLocaleString('en-US')} bytes`;
}
