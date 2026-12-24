import { Image as ImageIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ManagedMediaAsset } from '../../api/profileTypes';
import { formatByteSize, formatExactBytes } from '../../utils/byteSize';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { describeAsset, isPdfAsset } from './mediaBrowse';

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

function uploadedOn(asset: ManagedMediaAsset): string {
  const date = new Date(asset.uploaded_at ?? '');
  return Number.isNaN(date.getTime()) ? '' : `Uploaded ${DATE_FORMAT.format(date)}`;
}

/** One picture of the Visual Media Manager: click it to enlarge, or open the cloud file. */
export function MediaAssetCard({
  asset,
  previewUrl,
  onEnlarge,
  downloadControl,
}: {
  asset: ManagedMediaAsset;
  /** Empty when there is nothing to show yet. */
  previewUrl: string;
  onEnlarge: () => void;
  /** The download button, when there is a copy to download. */
  downloadControl?: ReactNode;
}) {
  const meta = describeAsset(asset);
  const isPdf = isPdfAsset(asset);
  const details = [
    asset.width && asset.height ? `${asset.width} × ${asset.height} px` : '',
    uploadedOn(asset),
  ].filter(Boolean);

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel transition hover:border-accent/40">
      <div className="group h-44 overflow-hidden border-b border-border-subtle bg-surface-elevated/60">
        {previewUrl ? (
          <button
            type="button"
            aria-label={`Enlarge ${meta.label}`}
            onClick={onEnlarge}
            className="flex h-full w-full cursor-zoom-in items-center justify-center p-3"
          >
            <img
              src={previewUrl}
              alt=""
              className={`transition duration-200 group-hover:scale-105 ${
                isPdf
                  ? 'max-h-36 max-w-full rounded bg-white object-contain p-2 shadow-xs'
                  : 'h-36 w-36 rounded-full border-2 border-accent object-cover shadow-xs'
              }`}
            />
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-text-muted">
            <ImageIcon className="h-7 w-7 opacity-40" aria-hidden="true" />
            <span className="text-[11px]">No preview yet</span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h4 className="cursor-text select-text text-xs font-semibold text-text-primary">
              {meta.label}
            </h4>
            <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[10px] font-medium text-text-secondary">
              {asset.asset_format.toUpperCase()}
            </span>
          </div>
          {meta.usage && (
            <p className="cursor-text select-text text-[11px] text-text-muted">{meta.usage}</p>
          )}
          {details.length > 0 && (
            <p className="cursor-text select-text text-[11px] text-text-muted">
              {details.join(' • ')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-2.5">
          <span className="flex items-center gap-1.5">
            {asset.cloudinary_url ? (
              <OpenLinkButton
                href={asset.cloudinary_url}
                label={isPdf ? 'Open PDF' : 'Open Image'}
                subject={meta.label}
              />
            ) : (
              <span className="text-[11px] text-text-muted">Not in the cloud</span>
            )}
            {downloadControl}
          </span>
          {asset.cloudinary_bytes ? (
            <span
              title={formatExactBytes(asset.cloudinary_bytes)}
              className="cursor-text select-text font-mono text-[11px] text-text-secondary"
            >
              {formatByteSize(asset.cloudinary_bytes)}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
