/** Says that the form holds what was typed before the app ended. */
export function RestoredDraftNote({ toDrop = 'cancel' }: { toDrop?: string }) {
  return (
    <p
      role="status"
      className="cursor-text select-text rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-info"
    >
      Your changes from last time are back. Save them, or {toDrop} to drop them.
    </p>
  );
}
