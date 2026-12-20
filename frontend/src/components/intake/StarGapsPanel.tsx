import { MessageSquarePlus } from 'lucide-react';

interface StarGapsPanelProps {
  /** Follow-up questions about missing STAR details (usually a result). */
  questions: readonly string[];
  /** Add the questions to the notes so the user can answer and draft again. */
  onAnswer: (questions: readonly string[]) => void;
}

/** The draft's STAR follow-up questions, shown only when there are some. */
export function StarGapsPanel({ questions, onAnswer }: StarGapsPanelProps) {
  if (questions.length === 0) {
    return null;
  }
  return (
    <div
      data-testid="intake-star-gaps"
      className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs"
    >
      <p className="cursor-text select-text font-semibold text-warning">
        Add the missing details to make this entry stronger (STAR: Situation, Task, Action,
        Result)
      </p>
      <ul className="list-disc space-y-1 pl-4 text-warning">
        {questions.map((question) => (
          <li key={question} className="cursor-text select-text">
            {question}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="cursor-text select-text text-[11px] text-warning">
          Results are never made up: answer in your notes, then draft again.
        </p>
        <button
          type="button"
          onClick={() => onAnswer(questions)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-600/40 bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-warning transition hover:border-amber-600"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          Answer in notes
        </button>
      </div>
    </div>
  );
}
