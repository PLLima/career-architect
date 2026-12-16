import {
  Check,
  CloudDownload,
  Copy,
  FileSignature,
  Image as ImageIcon,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { ManagedMediaAsset } from '../../api/profileTypes';
import { describeAssetSizes, formatByteSize } from '../../utils/byteSize';

interface MediaManagerViewProps {
  api: StudioApiClient;
  onProfilePhotoUpdated?: () => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

const ASSET_DESCRIPTIONS: Record<string, { label: string; usage: string }> = {
  'ProfilePhoto.jpg': {
    label: 'Profile Photo (High-Res)',
    usage: 'Master CV & Print (<= 1000 px, EXIF stripped)',
  },
  'ProfilePhoto_light.jpg': {
    label: 'Profile Photo (Light / ATS)',
    usage: 'Continental 1-Page Resumes & Web (<= 600 px, EXIF stripped)',
  },
  'Signature.pdf': {
    label: 'Handwritten Signature',
    usage: 'Cover Letters (Vector/Single-Page PDF)',
  },
};

export function MediaManagerView({
  api,
  onProfilePhotoUpdated,
}: MediaManagerViewProps) {
  const [assets, setAssets] = useState<ManagedMediaAsset[]>([]);
  const [cloudinaryConfigured, setCloudinaryConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<
    'photo' | 'signature' | 'sync' | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cacheVersion, setCacheVersion] = useState(1);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const signatureInputRef = useRef<HTMLInputElement>(null);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.fetchMediaAssets();
      setAssets(resp.assets);
      setCloudinaryConfigured(resp.cloudinary_configured);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to inspect visual media assets.',
      );
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const handlePhotoUpload = async (file: File) => {
    setBusyAction('photo');
    setError(null);
    setNotice(null);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const resp = await api.uploadProfilePhoto({
        filename: file.name,
        content_base64: contentBase64,
        sync_to_cloudinary: true,
      });
      setAssets(resp.assets);
      setCacheVersion((v) => v + 1);
      setNotice(
        `Processed EXIF-free variants (${formatByteSize(resp.default_bytes)} high-res & ${formatByteSize(resp.light_bytes)} light)${resp.uploaded_to_cloudinary ? ' and synced to Cloudinary + MongoDB.' : ' and cached locally.'}`,
      );
      onProfilePhotoUpdated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Profile photo upload failed.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignatureUpload = async (file: File) => {
    setBusyAction('signature');
    setError(null);
    setNotice(null);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const resp = await api.uploadSignature({
        filename: file.name,
        content_base64: contentBase64,
        sync_to_cloudinary: true,
      });
      setAssets(resp.assets);
      setCacheVersion((v) => v + 1);
      setNotice(
        `Saved Signature.pdf (${formatByteSize(resp.bytes_written)})${resp.uploaded_to_cloudinary ? ' and synced to Cloudinary.' : ' locally.'}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signature upload failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async () => {
    setBusyAction('sync');
    setError(null);
    setNotice(null);
    try {
      const resp = await api.syncMediaAssets();
      setAssets(resp.assets);
      setCacheVersion((v) => v + 1);
      setNotice(
        `Synced ${resp.synced_files.length} asset(s) from Cloudinary (${resp.synced_files.join(', ') || 'none'}).`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to sync media from Cloudinary.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyUrl = async (key: string, url: string) => {
    if (!url || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div className="space-y-4" data-testid="media-manager-view">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
            Visual Media Manager
          </h2>
          <p className="cursor-text select-text text-xs text-text-muted">
            Manage EXIF-stripped profile headshots and handwritten cover-letter
            signatures synced with Cloudinary{' '}
            <code className="font-mono text-[11px]">
              portfolio/images/profile
            </code>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Upload profile photo file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                void handlePhotoUpload(file);
              }
            }}
          />
          <input
            ref={signatureInputRef}
            type="file"
            accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
            aria-label="Upload signature file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                void handleSignatureUpload(file);
              }
            }}
          />
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => photoInputRef.current?.click()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {busyAction === 'photo' ? 'Processing...' : 'Upload Profile Photo'}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => signatureInputRef.current?.click()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-text-primary hover:border-accent hover:text-accent disabled:opacity-50"
          >
            <FileSignature className="h-3.5 w-3.5" />
            {busyAction === 'signature' ? 'Converting...' : 'Upload Signature'}
          </button>
          {cloudinaryConfigured && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleSync()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:border-accent hover:text-text-primary disabled:opacity-50"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              {busyAction === 'sync' ? 'Syncing...' : 'Sync from Cloudinary'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="cursor-text select-text rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-text-muted">Loading visual assets...</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {assets.map((asset) => {
            const meta = ASSET_DESCRIPTIONS[asset.local_filename] ?? {
              label: asset.local_filename,
              usage: asset.cloudinary_name,
            };
            const isPdf = asset.asset_format === 'pdf';
            const sizes = describeAssetSizes(
              asset.cloudinary_bytes,
              asset.local_bytes,
            );
            const previewUrl = api.getLocalMediaUrl(
              asset.local_filename,
              isPdf,
              cacheVersion,
            );
            return (
              <article
                key={asset.local_filename}
                className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel"
              >
                <div className="flex h-44 items-center justify-center border-b border-border-subtle bg-surface-elevated/60 p-3">
                  {asset.cached_locally ? (
                    <img
                      src={previewUrl}
                      alt={meta.label}
                      className={
                        isPdf
                          ? 'max-h-36 max-w-full rounded bg-white object-contain p-2 shadow-xs'
                          : 'h-36 w-36 rounded-full border-2 border-accent object-cover shadow-xs'
                      }
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-text-muted">
                      <ImageIcon className="h-7 w-7 opacity-40" />
                      <span className="text-[11px]">Not cached locally</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="cursor-text select-text text-xs font-semibold text-text-primary">
                        {meta.label}
                      </h3>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <ShieldCheck className="h-2.5 w-2.5" />
                        {asset.asset_format.toUpperCase()}
                      </span>
                    </div>
                    <p className="cursor-text select-text text-[11px] text-text-muted">
                      {meta.usage}
                    </p>
                    <p
                      data-testid={`media-size-${asset.local_filename}`}
                      title={sizes.title || undefined}
                      className="cursor-text select-text font-mono text-[10px] text-text-secondary"
                    >
                      {asset.local_filename} • {sizes.label}
                    </p>
                  </div>

                  {asset.cloudinary_url && (
                    <div className="flex items-center justify-between gap-1.5 rounded-lg border border-border-subtle bg-surface-base px-2 py-1">
                      <span className="cursor-text select-text truncate font-mono text-[10px] text-text-muted">
                        {asset.cloudinary_name}
                      </span>
                      <button
                        type="button"
                        aria-label={`Copy ${meta.label} URL`}
                        onClick={() =>
                          void handleCopyUrl(
                            asset.local_filename,
                            asset.cloudinary_url,
                          )
                        }
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[10px] font-medium text-accent hover:underline"
                      >
                        {copiedKey === asset.local_filename ? (
                          <>
                            <Check className="h-3 w-3" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy URL
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
