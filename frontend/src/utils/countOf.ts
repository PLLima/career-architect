/** A count with its noun in agreement: "1 error", "3 errors", "2 entries". */
export function countOf(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
