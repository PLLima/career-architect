import { describe, expect, it } from 'vitest';
import { describeAssetSizes, formatByteSize, formatExactBytes } from './byteSize';

describe('byteSize', () => {
  it('formats SI units that match desktop file managers', () => {
    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(136_010)).toBe('136.0 kB');
    expect(formatByteSize(39_065)).toBe('39.1 kB');
    expect(formatByteSize(9_816_517)).toBe('9.82 MB');
    expect(formatByteSize(2_500_000_000)).toBe('2.50 GB');
    expect(formatByteSize(0)).toBe('—');
    expect(formatByteSize(null)).toBe('—');
    expect(formatByteSize(undefined)).toBe('—');
    expect(formatByteSize(Number.NaN)).toBe('—');
    expect(formatExactBytes(9_816_517)).toBe('9,816,517 bytes');
  });

  it('describes Cloudinary originals and optimized local caches', () => {
    expect(describeAssetSizes(9_816_517, 136_010)).toEqual({
      label: 'Cloud 9.82 MB • Local cache 136.0 kB',
      title: 'Cloud: 9,816,517 bytes • Local cache: 136,010 bytes',
    });
    expect(describeAssetSizes(10_448, 10_448)).toEqual({
      label: '10.4 kB',
      title: 'Cloud: 10,448 bytes • Local cache: 10,448 bytes',
    });
    expect(describeAssetSizes(281_824, null)).toEqual({
      label: 'Cloud 281.8 kB • Not cached',
      title: 'Cloud: 281,824 bytes',
    });
    expect(describeAssetSizes(undefined, 39_065)).toEqual({
      label: '39.1 kB',
      title: 'Local cache: 39,065 bytes',
    });
    expect(describeAssetSizes(null, 0)).toEqual({ label: 'Not cached', title: '' });
  });
});
