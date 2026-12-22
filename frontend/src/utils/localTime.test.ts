import { describe, expect, it, vi } from 'vitest';
import { localIsoTime } from './localTime';

describe('localIsoTime', () => {
  it.each([
    [-60, '2026-12-23T00:07:44'],
    [0, '2026-12-22T23:07:44'],
    [180, '2026-12-22T20:07:44'],
  ])('gives the date of a computer %i minutes behind UTC', (offset, expected) => {
    const now = new Date('2026-12-22T23:07:44Z');
    vi.spyOn(now, 'getTimezoneOffset').mockReturnValue(offset);
    expect(localIsoTime(now)).toBe(expected);
  });
});
