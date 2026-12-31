import { TriangleAlert } from 'lucide-react';

/** What can rule somebody out and no number can weigh, such as a PhD that is asked for. */
export const FitNotes = ({ notes }: { notes: readonly string[] }) =>
  notes.length > 0 && (
    <ul className="space-y-1">
      {notes.map((note) => (
        <li key={note} className="flex gap-1.5 text-xs leading-relaxed text-text-secondary">
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
          <span className="min-w-0 cursor-text select-text wrap-anywhere">{note}</span>
        </li>
      ))}
    </ul>
  );
