/** What each managed picture is, and the criteria the Visual Media Manager browses by. */
import type { ManagedMediaAsset } from '../../api/profileTypes';
import {
  choiceSort,
  distinctOptions,
  yesNoFilter,
  type BrowseConfig,
  type FilterDef,
} from '../../utils/browse';

interface AssetMeta {
  label: string;
  kind: 'Photo' | 'Signature' | 'Other';
  usage: string;
  /** The documents that use it. */
  usedIn: string[];
}

const ASSET_META: Record<string, AssetMeta> = {
  'ProfilePhoto.jpg': {
    label: 'Profile Photo (High-Res)',
    kind: 'Photo',
    usage: 'Master CV & print (up to 1000 px)',
    usedIn: ['Master CV'],
  },
  'ProfilePhoto_light.jpg': {
    label: 'Profile Photo (Light / ATS)',
    kind: 'Photo',
    usage: 'Continental 1-page resumes & web (up to 600 px)',
    usedIn: ['Resumes', 'Website'],
  },
  'Signature.pdf': {
    label: 'Handwritten Signature',
    kind: 'Signature',
    usage: 'Cover letters (single-page vector PDF)',
    usedIn: ['Cover letters'],
  },
};

export function describeAsset(asset: ManagedMediaAsset): AssetMeta {
  return (
    ASSET_META[asset.local_filename] ?? {
      label: asset.cloudinary_name,
      kind: 'Other',
      usage: '',
      usedIn: [],
    }
  );
}

export const isPdfAsset = (asset: ManagedMediaAsset) => asset.asset_format === 'pdf';

export function mediaSearchText(asset: ManagedMediaAsset): string {
  const meta = describeAsset(asset);
  return [meta.label, meta.kind, meta.usage, ...meta.usedIn, asset.asset_format].join(' ');
}

function listFilter(
  key: string,
  label: string,
  allLabel: string,
  read: (asset: ManagedMediaAsset) => string[],
): FilterDef<ManagedMediaAsset, null> {
  return {
    key,
    label,
    allLabel,
    options: (assets) =>
      distinctOptions(assets, (asset) => read(asset).map((value) => ({ value, label: value }))),
    matches: (asset, value) => read(asset).includes(value),
  };
}

const pixels = (asset: ManagedMediaAsset) =>
  asset.width && asset.height ? asset.width * asset.height : null;

const kindOf = (asset: ManagedMediaAsset) => describeAsset(asset).kind;
export const formatOf = (asset: ManagedMediaAsset) => asset.asset_format.toUpperCase();

export const isInCloud = (asset: ManagedMediaAsset) => Boolean(asset.cloudinary_bytes);

const cloudFilter = yesNoFilter<ManagedMediaAsset, null>(
  'cloud',
  'Cloud copy',
  'Any status',
  isInCloud,
  'Saved in the cloud',
  'Not in the cloud',
);

export const MEDIA_BROWSE_CONFIG: BrowseConfig<ManagedMediaAsset, null> = {
  filters: [
    listFilter('kind', 'Type', 'All types', (asset) => [kindOf(asset)]),
    listFilter('usedIn', 'Used in', 'Any document', (asset) => describeAsset(asset).usedIn),
    listFilter('format', 'Format', 'All formats', (asset) => [formatOf(asset)]),
    cloudFilter,
  ],
  sorts: [
    {
      key: 'name',
      label: 'Name',
      defaultDir: 'asc',
      value: (asset) => describeAsset(asset).label,
    },
    { key: 'kind', label: 'Type', defaultDir: 'asc', value: kindOf },
    { key: 'format', label: 'Format', defaultDir: 'asc', value: formatOf },
    choiceSort(cloudFilter),
    {
      key: 'size',
      label: 'Cloud size',
      defaultDir: 'desc',
      value: (asset) => asset.cloudinary_bytes ?? null,
    },
    { key: 'resolution', label: 'Resolution', defaultDir: 'desc', value: pixels },
    {
      key: 'uploaded',
      label: 'Last uploaded',
      defaultDir: 'desc',
      value: (asset) => asset.uploaded_at || null,
    },
  ],
};
