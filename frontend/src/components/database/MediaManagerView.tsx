import { CloudDownload, FileSignature, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { ManagedMediaAsset } from '../../api/profileTypes';
import { useBrowse } from '../../hooks/useBrowse';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { useLocalSave } from '../../hooks/useLocalSave';
import { countOf } from '../../utils/countOf';
import { formatByteSize } from '../../utils/byteSize';
import { errorMessage } from '../../utils/errorMessage';
import { saveMediaFiles } from '../../utils/localExport';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { deleteHoverClass, iconButtonClass } from '../ui/dialogButtons';
import { SortControls } from '../ui/SortControls';
import { DownloadAllButton, DownloadButton } from '../ui/DownloadButtons';
import { Lightbox } from '../ui/Lightbox';
import { LocalSaveNotice } from '../ui/LocalSaveNotice';
import { DeleteMediaDialog } from './DeleteMediaDialog';
import { MediaAssetCard } from './MediaAssetCard';
import {
  MEDIA_BROWSE_CONFIG,
  describeAsset,
  isInCloud,
  isPdfAsset,
  mediaSearchText,
} from './mediaBrowse';

interface MediaManagerViewProps {
  api: StudioApiClient;
  onProfilePhotoUpdated?: () => void;
  onProfilePhotoRemoved?: () => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('The selected file could not be read.'));
    reader.readAsDataURL(file);
  });
}

export function MediaManagerView({
  api,
  onProfilePhotoUpdated,
  onProfilePhotoRemoved,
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
  const [enlarged, setEnlarged] = useState<ManagedMediaAsset | null>(null);
  const [toDelete, setToDelete] = useState<ManagedMediaAsset | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The Delete button disappears once its file has neither a local nor a cloud copy.
  useFocusWhenGone(toDelete !== null, headingRef);
  const browse = useBrowse({
    items: assets,
    config: MEDIA_BROWSE_CONFIG,
    ctx: null,
    searchText: mediaSearchText,
  });

  const saving = useLocalSave();
  /** A copy exists on this computer, or the backend can fetch it from the cloud first. */
  const canDownload = (asset: ManagedMediaAsset) =>
    asset.cached_locally || (cloudinaryConfigured && Boolean(asset.cloudinary_url));
  const canDelete = (asset: ManagedMediaAsset) =>
    asset.cached_locally || (cloudinaryConfigured && (isInCloud(asset) || Boolean(asset.cloudinary_url)));
  const downloadable = browse.visible.filter(canDownload);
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
        errorMessage(err, 'Could not load your media.'),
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
        `Saved the photo without its camera and location data (${formatByteSize(resp.default_bytes)} high-res & ${formatByteSize(resp.light_bytes)} light)${resp.uploaded_to_cloudinary ? ' and synced it to the cloud.' : ' on this computer.'}`,
      );
      onProfilePhotoUpdated?.();
    } catch (err) {
      setError(
        errorMessage(err, 'Profile photo upload failed.'),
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
        `Saved the signature (${formatByteSize(resp.bytes_written)})${resp.uploaded_to_cloudinary ? ' and synced it to the cloud.' : ' on this computer.'}`,
      );
    } catch (err) {
      setError(errorMessage(err, 'Signature upload failed.'));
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
        resp.synced_files.length === 0
          ? 'Nothing to download from the cloud.'
          : `Downloaded ${countOf(resp.synced_files.length, 'media file')} from the cloud.`,
      );
    } catch (err) {
      setError(
        errorMessage(err, 'Could not download your media from the cloud.'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (asset: ManagedMediaAsset) => {
    setDeleting(true);
    setDeleteError(null);
    setError(null);
    setNotice(null);
    try {
      const resp = await api.deleteMediaAsset(asset.local_filename);
      setAssets(resp.assets);
      setCacheVersion((v) => v + 1);
      setToDelete(null);
      setEnlarged((open) => (open?.local_filename === asset.local_filename ? null : open));
      const meta = describeAsset(asset);
      const where =
        resp.deleted_local && resp.deleted_cloud
          ? 'from this computer and the cloud'
          : resp.deleted_cloud
            ? 'from the cloud'
            : 'from this computer';
      setNotice(`Deleted ${meta.label} ${where}.`);
      if (meta.kind === 'Photo') {
        onProfilePhotoRemoved?.();
      }
    } catch (err) {
      setDeleteError(errorMessage(err, 'The media file could not be deleted.'));
    } finally {
      setDeleting(false);
    }
  };

  /** The local copy, or the cloud image before the first sync (PDFs need the local copy). */
  const previewUrl = (asset: ManagedMediaAsset): string => {
    if (asset.cached_locally) {
      return api.getLocalMediaUrl(asset.local_filename, isPdfAsset(asset), cacheVersion);
    }
    return isPdfAsset(asset) || !asset.cloudinary_bytes ? '' : asset.cloudinary_url;
  };

  return (
    <>
      <div className="@container space-y-4" data-testid="media-manager-view">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
          <div>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="cursor-text select-text text-base font-semibold text-text-primary"
            >
              Visual Media Manager
            </h2>
            <p className="cursor-text select-text text-xs text-text-muted">
              Your profile photo and handwritten signature for resumes and cover
              letters. Uploaded photos are cleaned of camera and location data.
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
              disabled={busyAction !== null || deleting}
              onClick={() => photoInputRef.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {busyAction === 'photo' ? 'Processing...' : 'Upload Profile Photo'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null || deleting}
              onClick={() => signatureInputRef.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-text-primary hover:border-accent hover:text-accent disabled:opacity-50"
            >
              <FileSignature className="h-3.5 w-3.5" />
              {busyAction === 'signature' ? 'Converting...' : 'Upload Signature'}
            </button>
            <DownloadAllButton
              count={downloadable.length}
              busy={saving.busyKey === 'all'}
              disabled={saving.busyKey !== null || deleting}
              onClick={() => void saving.save('all', () => saveMediaFiles(api, downloadable))}
            />
            {cloudinaryConfigured && (
              <button
                type="button"
                disabled={busyAction !== null || deleting}
                onClick={() => void handleSync()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:border-accent hover:text-text-primary disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                {busyAction === 'sync' ? 'Syncing...' : 'Sync from Cloud'}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-danger">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="cursor-text select-text rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-success">
            {notice}
          </div>
        )}
        <LocalSaveNotice result={saving.result} error={saving.error} onDismiss={saving.dismiss} />

        {loading ? (
          <p className="text-xs text-text-muted">Loading visual assets...</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
                Files ({browse.visible.length})
              </h3>
              <SortControls {...browse.sortProps} />
            </div>
            <BrowseBar itemNoun="media files" {...browse.barProps} />
            {browse.pageItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                No media files match the current filters.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 @md:grid-cols-2 @3xl:grid-cols-3">
                {browse.pageItems.map((asset) => (
                  <MediaAssetCard
                    key={asset.local_filename}
                    asset={asset}
                    previewUrl={previewUrl(asset)}
                    onEnlarge={() => setEnlarged(asset)}
                    downloadControl={
                      canDownload(asset) ? (
                        <DownloadButton
                          subject={describeAsset(asset).label}
                          busy={saving.busyKey === asset.local_filename}
                          disabled={saving.busyKey !== null || deleting}
                          onClick={() =>
                            void saving.save(asset.local_filename, () =>
                              saveMediaFiles(api, [asset]),
                            )
                          }
                        />
                      ) : undefined
                    }
                    deleteControl={
                      canDelete(asset) ? (
                        <button
                          type="button"
                          aria-label={`Delete ${describeAsset(asset).label}`}
                          title={`Delete ${describeAsset(asset).label}`}
                          disabled={busyAction !== null || saving.busyKey !== null || deleting}
                          onClick={() => {
                            setDeleteError(null);
                            setToDelete(asset);
                          }}
                          className={`${iconButtonClass} ${deleteHoverClass}`}
                        >
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      ) : undefined
                    }
                  />
                ))}
              </div>
            )}
            {browse.visible.length > PAGE_SIZE_OPTIONS[0] && (
              <PaginationControls
                label="Media pages"
                itemNoun="media files"
                {...browse.paginationProps}
              />
            )}
          </>
        )}
      </div>

      {toDelete && (
        <DeleteMediaDialog
          asset={toDelete}
          cloudinaryConfigured={cloudinaryConfigured}
          busy={deleting}
          error={deleteError}
          onConfirm={() => void handleDelete(toDelete)}
          onCancel={() => setToDelete(null)}
        />
      )}

      {enlarged && (
        <Lightbox
          title={describeAsset(enlarged).label}
          src={previewUrl(enlarged)}
          onClose={() => setEnlarged(null)}
        />
      )}
    </>
  );
}
