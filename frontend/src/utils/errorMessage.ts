/** The message of a thrown `Error`, or `fallback` for anything else (or an empty message). */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
