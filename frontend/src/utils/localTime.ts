/**
 * "2026-12-23T00:07:44" in the computer's time zone. `toISOString` alone gives
 * the day before to someone east of Greenwich just after midnight.
 */
export function localIsoTime(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 19);
}

/**
 * The day, in the computer's time zone, of a stored time stamp ("2026-12-22T23:35:36+00:00"
 * is December 23 in Paris). One without a time zone already holds the local time.
 */
export function localIsoDate(timestamp: string): string {
  const time = timestamp.length > 10 ? new Date(timestamp) : null;
  return time && !Number.isNaN(time.getTime())
    ? localIsoTime(time).slice(0, 10)
    : timestamp.slice(0, 10);
}

const LONG_DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' });

/** "December 23, 2026", in the computer's time zone; nothing for an unknown date. */
export function longDay(timestamp: string | Date): string {
  const time = new Date(timestamp);
  return Number.isNaN(time.getTime()) ? '' : LONG_DAY.format(time);
}

const TIME = new Intl.DateTimeFormat('en-US', { timeStyle: 'short' });

/** "today at 2:05 PM" or "on December 23, 2026", in the computer's time zone. */
export function dayOrTime(timestamp: string, now: Date = new Date()): string {
  return localIsoDate(timestamp) === localIsoDate(now.toISOString())
    ? `today at ${TIME.format(new Date(timestamp)).replace('\u202f', ' ')}`
    : `on ${longDay(timestamp)}`;
}
