import { History } from 'lucide-react';
import { TONES } from './tones';

/** Says that the form holds what was typed before the app ended. */
export function RestoredDraftNote({ toDrop = 'cancel' }: { toDrop?: string }) {
  return (
    <p
      role="status"
      className={`flex cursor-text select-text items-start gap-2 rounded-lg border px-3 py-2 text-xs ${TONES.neutral.pill}`}
    >
      <History aria-hidden="true" className="h-4 w-4 shrink-0" />
      Your changes from last time are back. Save them, or {toDrop} to drop them.
    </p>
  );
}
