import { describe, expect, it, vi } from 'vitest';
import { dayOrTime, localIsoDate, localIsoTime } from './localTime';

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

describe('localIsoDate', () => {
  it.each([
    ['2026-12-22T23:35:36.365269+00:00', -60, '2026-12-23'],
    ['2026-12-22T23:35:36Z', 0, '2026-12-22'],
    ['2026-12-23T02:10:00+00:00', 180, '2026-12-22'],
  ])('gives the local day of %s', (stored, offset, expected) => {
    const spy = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(offset);
    expect(localIsoDate(stored)).toBe(expected);
    spy.mockRestore();
  });

  it('keeps the day of a time stamp without a time zone, a lone date and other text', () => {
    expect(localIsoDate('2026-11-18T21:25:00')).toBe('2026-11-18');
    expect(localIsoDate('2026-11-18')).toBe('2026-11-18');
    expect(localIsoDate('unknown date')).toBe('unknown da');
    expect(localIsoDate('')).toBe('');
  });
});

describe('dayOrTime', () => {
  const now = new Date(2026, 11, 24, 18, 30);

  it('gives the time of something that happened today', () => {
    expect(dayOrTime(new Date(2026, 11, 24, 14, 5).toISOString(), now)).toBe('today at 2:05 PM');
  });

  it('gives the day of anything older', () => {
    expect(dayOrTime(new Date(2026, 11, 23, 14, 5).toISOString(), now)).toBe(
      'on December 23, 2026',
    );
  });
});
