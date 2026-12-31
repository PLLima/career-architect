import { describe, expect, it } from 'vitest';
import { makeFoundJob } from '../../test/digest';
import {
  daysSince,
  experienceText,
  lengthText,
  openNotes,
  payOrder,
  payText,
  postedText,
  startText,
} from './jobTexts';

/** The day `days` before today, as a list gives it. */
const dayBefore = (days: number) => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

describe('what a found job says', () => {
  it.each([
    [0, 'Posted today'],
    [1, 'Posted yesterday'],
    [30, 'Posted 30 days ago'],
  ])('says how long ago a job was posted: %i', (days, text) => {
    expect(postedText(makeFoundJob({ posted_at: dayBefore(days) }))).toBe(text);
  });

  it('gives an older day, and one that is still to come, as a date', () => {
    expect(postedText(makeFoundJob({ posted_at: '2024-02-29' }))).toBe('Posted on February 29, 2024');
    expect(postedText(makeFoundJob({ posted_at: '2999-01-01' }))).toBe('Posted on January 1, 2999');
    expect(postedText(makeFoundJob({ posted_at: null, first_seen_at: dayBefore(0) }))).toBe(
      'Found today',
    );
    expect(daysSince('2026-12-01', '2026-12-31')).toBe(30);
  });

  it('writes the pay with its currency and its period', () => {
    const pay = { least: 1200, most: 1500, currency: 'EUR', per: 'month' } as const;
    expect(payText(makeFoundJob({ pay }))).toBe('€1,200–€1,500 a month');
    expect(payText(makeFoundJob({ pay: { ...pay, least: 1500 } }))).toBe('€1,500 a month');
    expect(payText(makeFoundJob())).toBe('');
    // An hourly rate and a monthly pay are compared as a year of them.
    expect(payOrder(makeFoundJob({ pay }))).toBe('EUR 18000');
    expect(payOrder(makeFoundJob({ pay: { ...pay, most: 15, per: 'hour' } }))).toBe('EUR 27300');
    expect(payOrder(makeFoundJob())).toBeNull();
  });

  it('writes the start, the length and the experience', () => {
    expect(['now', '2027-03', ''].map(startText)).toEqual(['Right away', 'March 2027', '']);
    const lasting = (least: number, most: number) => lengthText(makeFoundJob({ lasts: { least, most } }));
    expect([lasting(4, 6), lasting(6, 6), lasting(1, 1)]).toEqual([
      '4 to 6 months',
      '6 months',
      '1 month',
    ]);
    const asking = (experience: number | null) => experienceText(makeFoundJob({ experience }));
    expect([asking(null), asking(0), asking(1)]).toEqual(['', 'None needed', 'At least 1 year']);
  });

  it('names what is left open once, in one order', () => {
    expect(openNotes(makeFoundJob())).toEqual([]);
    expect(openNotes(makeFoundJob({ open: ['start', 'pay', 'country'] }))).toEqual([
      'Not stated: the country, the pay, and the start.',
    ]);
    expect(openNotes(makeFoundJob({ open: ['region', 'country', 'region', 'duration'] }))).toEqual([
      'Not stated: the country, the region, and the length.',
    ]);
  });
});
