/**
 * "2026-12-23T00:07:44" in the computer's time zone. `toISOString` alone gives
 * the day before to someone east of Greenwich just after midnight.
 */
export function localIsoTime(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 19);
}
