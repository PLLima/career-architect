import { HelpCircle, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import type { ClarificationQuestion } from '../api/types';
import { submitShortcutLabel, useTextHistory } from '../hooks/useTextHistory';
import { formatClarificationBlock } from '../utils/clarification';
import { primaryButtonClass, secondaryButtonClass } from './ui/dialogButtons';
import { DialogFrame } from './ui/DialogFrame';

interface ClarificationDialogProps {
  questions: ClarificationQuestion[];
  actionLabel: string;
  onConfirm: (clarificationBlock: string) => void;
  onSkip: () => void;
  onCancel: () => void;
}

function buildInitialAnswers(
  questions: ClarificationQuestion[],
): Record<string, string> {
  const initial: Record<string, string> = {};
  for (const q of questions) {
    initial[q.id] = q.suggested_default || '';
  }
  return initial;
}

const ANSWER_FIELD_CLASS =
  'w-full cursor-text rounded-lg border border-border-subtle bg-surface-elevated text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none';

/** One answer box, with Ctrl/Cmd+Enter to apply, and where its suggestion comes from. */
function ClarificationAnswer({
  question,
  labelId,
  value,
  onChange,
  onSubmit,
}: {
  question: ClarificationQuestion;
  labelId: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const bindings = useTextHistory<HTMLInputElement & HTMLTextAreaElement>({
    value,
    onChange,
    onSubmit,
  });
  const sourceId = question.suggestion_source ? `clarify-source-${question.id}` : undefined;
  const common = {
    id: `clarify-${question.id}`,
    'aria-labelledby': labelId,
    'aria-describedby': sourceId,
    placeholder: question.placeholder,
    ...bindings,
  };
  return (
    <>
      {question.multiline ? (
        <textarea
          rows={3}
          {...common}
          className={`${ANSWER_FIELD_CLASS} resize-y p-2.5 font-sans`}
        />
      ) : (
        <input type="text" {...common} className={`${ANSWER_FIELD_CLASS} px-3 py-2`} />
      )}
      {sourceId && (
        <p
          id={sourceId}
          className="cursor-text select-text break-words text-[11px] leading-relaxed text-text-muted"
        >
          {question.suggestion_source}
        </p>
      )}
    </>
  );
}

export function ClarificationDialog({
  questions,
  actionLabel,
  onConfirm,
  onSkip,
  onCancel,
}: ClarificationDialogProps) {
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    buildInitialAnswers(questions),
  );

  const formId = useId();

  const confirm = () => onConfirm(formatClarificationBlock(questions, answers));
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    confirm();
  };

  return (
    <DialogFrame
      testId="clarification-dialog"
      icon={HelpCircle}
      widthClass="max-w-lg"
      title="Quick Clarifications Before Generating"
      description="These details are missing from the posting and your database. All fields are optional, and your answers can be suggested for other positions later."
      closeLabel="Cancel clarification"
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={onSkip} className={secondaryButtonClass}>
            Skip &amp; {actionLabel}
          </button>
          <button
            type="submit"
            form={formId}
            title={`Apply & ${actionLabel} (${submitShortcutLabel()})`}
            className={primaryButtonClass}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Apply &amp; {actionLabel}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={handleSubmit}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"
      >
        {questions.map((q) => {
          const labelId = `clarify-label-${q.id}`;
          return (
            <div key={q.id} className="space-y-1.5">
              <span
                id={labelId}
                className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
              >
                {q.label}
              </span>
              <p className="cursor-text select-text text-xs leading-relaxed text-text-secondary">
                {q.question}
              </p>
              <ClarificationAnswer
                question={q}
                labelId={labelId}
                value={answers[q.id] ?? ''}
                onChange={(value) => setAnswers((prev) => ({ ...prev, [q.id]: value }))}
                onSubmit={confirm}
              />
            </div>
          );
        })}
      </form>
    </DialogFrame>
  );
}
