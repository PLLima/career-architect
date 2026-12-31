/** A count with its noun in agreement: "1 error", "3 errors", "3,600 entries". */
export function countOf(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : plural}`;
}
