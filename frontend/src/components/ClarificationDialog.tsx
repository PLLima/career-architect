import { HelpCircle, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ClarificationQuestion } from '../api/types';
import { formatClarificationBlock } from '../utils/clarification';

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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onConfirm(formatClarificationBlock(questions, answers));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="clarification-dialog-title"
        data-testid="clarification-dialog"
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="clarification-dialog-title"
                className="cursor-text select-text text-sm font-semibold text-text-primary"
              >
                Quick Clarifications Before Generating
              </h2>
              <p className="mt-0.5 cursor-text select-text text-xs text-text-muted">
                These details are missing from the posting and your database. All
                fields are optional and apply only to this run.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cancel clarification"
            onClick={onCancel}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-elevated hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {questions.map((q) => {
              const inputId = `clarify-${q.id}`;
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
                  {q.multiline ? (
                    <textarea
                      id={inputId}
                      aria-labelledby={labelId}
                      rows={3}
                      value={answers[q.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder={q.placeholder}
                      className="w-full cursor-text resize-y rounded-lg border border-border-subtle bg-surface-elevated p-2.5 font-sans text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                  ) : (
                    <input
                      id={inputId}
                      aria-labelledby={labelId}
                      type="text"
                      value={answers[q.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder={q.placeholder}
                      className="w-full cursor-text rounded-lg border border-border-subtle bg-surface-elevated px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle bg-surface-elevated/40 px-5 py-3">
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-3.5 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-accent/50 hover:text-text-primary"
            >
              Skip &amp; {actionLabel}
            </button>
            <button
              type="submit"
              className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Apply &amp; {actionLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
