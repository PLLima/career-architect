import {
  CalendarDays,
  Cloud,
  CloudOff,
  File,
  HardDrive,
  Image as ImageIcon,
  MonitorOff,
  Scaling,
} from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { ManagedMediaAsset } from '../../api/profileTypes';
import { formatByteSize, formatExactBytes } from '../../utils/byteSize';
import { Fact } from '../ui/Fact';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { Pill } from '../ui/Pill';
import { describeAsset, formatOf, isInCloud, isPdfAsset } from './mediaBrowse';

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
  deleteControl,
}: {
  asset: ManagedMediaAsset;
  /** Empty when there is nothing to show yet. */
  previewUrl: string;
  onEnlarge: () => void;
  /** The download button, when there is a copy to download. */
  downloadControl?: ReactNode;
  /** The delete button, when a local or cloud copy can be removed. */
  deleteControl?: ReactNode;
}) {
  const meta = describeAsset(asset);
  const isPdf = isPdfAsset(asset);
  const titleId = useId();
  const uploaded = uploadedOn(asset);

  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel transition hover:border-accent/40"
    >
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
        <div className="space-y-1.5">
          <h4
            id={titleId}
            className="cursor-text select-text text-sm font-semibold leading-snug wrap-anywhere text-text-primary"
          >
            {meta.label}
          </h4>
          {meta.usage && (
            <p className="cursor-text select-text text-xs text-text-secondary">{meta.usage}</p>
          )}
          <p className="flex cursor-text select-text flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
            <Fact icon={File}>{formatOf(asset)}</Fact>
            {asset.width && asset.height && (
              <Fact icon={Scaling}>{`${asset.width} × ${asset.height} px`}</Fact>
            )}
            {asset.cloudinary_bytes ? (
              <span title={formatExactBytes(asset.cloudinary_bytes)}>
                <Fact icon={HardDrive}>{formatByteSize(asset.cloudinary_bytes)}</Fact>
              </span>
            ) : null}
            {uploaded && <Fact icon={CalendarDays}>{uploaded}</Fact>}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {/* With an address but no size, nobody knows yet. */}
            {isInCloud(asset) && <Pill icon={Cloud}>Saved in the cloud</Pill>}
            {!asset.cloudinary_url && <Pill icon={CloudOff}>Not in the cloud</Pill>}
            {!asset.cached_locally && <Pill icon={MonitorOff}>Not on this computer</Pill>}
          </div>
        </div>

        {(asset.cloudinary_url || downloadControl || deleteControl) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle/70 pt-2.5">
            {asset.cloudinary_url && (
              <OpenLinkButton
                href={asset.cloudinary_url}
                label={isPdf ? 'Open PDF' : 'Open Image'}
                subject={meta.label}
                large
              />
            )}
            {downloadControl}
            {deleteControl}
          </div>
        )}
      </div>
    </article>
  );
}
