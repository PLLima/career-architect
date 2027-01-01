import type { ManagedMediaAsset } from '../../api/profileTypes';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { describeAsset, isInCloud } from './mediaBrowse';

interface DeleteMediaDialogProps {
  asset: ManagedMediaAsset;
  cloudinaryConfigured: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

function impactSentence(filename: string): string {
  switch (filename) {
    case 'ProfilePhoto.jpg':
      return (
        'Later Master CVs are made without a photo until you upload a new one. ' +
        'The light profile photo stays unless you delete it too.'
      );
    case 'ProfilePhoto_light.jpg':
      return (
        'Later one-page resumes are made without a photo until you upload a new one. ' +
        'The high-res profile photo stays unless you delete it too.'
      );
    case 'Signature.pdf':
      return 'Later cover letters are made without a signature until you upload a new one.';
    default:
      return 'Later documents leave it out until you upload a new one.';
  }
}

/** Asks before a profile photo or signature file is deleted, and says what goes and what stays. */
export function DeleteMediaDialog({
  asset,
  cloudinaryConfigured,
  busy,
  error,
  onConfirm,
  onCancel,
}: DeleteMediaDialogProps) {
  const meta = describeAsset(asset);
  const hasLocal = asset.cached_locally;
  const hasCloud = cloudinaryConfigured && (isInCloud(asset) || Boolean(asset.cloudinary_url));
  const locationText =
    hasLocal && hasCloud
      ? 'from this computer and from the cloud'
      : hasCloud
        ? 'from the cloud'
        : 'from this computer';
  const confirmLabel =
    meta.kind === 'Photo'
      ? 'Delete Photo'
      : meta.kind === 'Signature'
        ? 'Delete Signature'
        : 'Delete File';

  return (
    <ConfirmDialog
      title={`Delete ${meta.label}?`}
      confirmLabel={confirmLabel}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      “{meta.label}” is deleted {locationText} for good. {impactSentence(asset.local_filename)}
    </ConfirmDialog>
  );
}
