import { describe, expect, it } from 'vitest';
import { formatByteSize, formatExactBytes } from './byteSize';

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
});
