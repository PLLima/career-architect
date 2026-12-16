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

export interface AssetSizeSummary {
  /** Short visible label, e.g. `Cloud 9.82 MB • Local cache 136.0 kB`. */
  label: string;
  /** Tooltip with exact byte counts for each copy. */
  title: string;
}

function hasBytes(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

/**
 * Describe the Cloudinary original and the optimized local LaTeX cache sizes.
 * Profile photos are downscaled when cached locally, so the two copies can
 * legitimately differ by orders of magnitude; both are shown when they differ.
 */
export function describeAssetSizes(
  cloudBytes: number | null | undefined,
  localBytes: number | null | undefined,
): AssetSizeSummary {
  const cloud = hasBytes(cloudBytes) ? cloudBytes : null;
  const local = hasBytes(localBytes) ? localBytes : null;
  const titleParts: string[] = [];
  if (cloud !== null) {
    titleParts.push(`Cloud: ${formatExactBytes(cloud)}`);
  }
  if (local !== null) {
    titleParts.push(`Local cache: ${formatExactBytes(local)}`);
  }
  const title = titleParts.join(' • ');

  if (cloud !== null && local !== null) {
    if (cloud === local) {
      return { label: formatByteSize(cloud), title };
    }
    return {
      label: `Cloud ${formatByteSize(cloud)} • Local cache ${formatByteSize(local)}`,
      title,
    };
  }
  if (cloud !== null) {
    return { label: `Cloud ${formatByteSize(cloud)} • Not cached`, title };
  }
  if (local !== null) {
    return { label: formatByteSize(local), title };
  }
  return { label: 'Not cached', title: '' };
}
