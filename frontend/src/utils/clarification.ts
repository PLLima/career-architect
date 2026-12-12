import type { ClarificationQuestion } from '../api/types';

/**
 * Format non-empty candidate clarification answers into a structured context block
 * injected only into the active generation run (never mutating MongoDB records).
 */
export function formatClarificationBlock(
  questions: ClarificationQuestion[],
  answers: Record<string, string>,
): string {
  const lines = questions
    .map((q) => {
      const value = (answers[q.id] ?? '').trim();
      return value ? `- ${q.label}: ${value}` : '';
    })
    .filter(Boolean);
  if (lines.length === 0) {
    return '';
  }
  return `[Candidate Clarifications]\n${lines.join('\n')}`;
}

export function mergeClarificationsIntoJd(
  baseJobDescription: string,
  clarificationBlock: string,
): string {
  const base = baseJobDescription.trim();
  const block = clarificationBlock.trim();
  if (!block) {
    return baseJobDescription;
  }
  return base ? `${base}\n\n${block}` : block;
}
