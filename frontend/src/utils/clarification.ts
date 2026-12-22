import type { ClarificationQuestion } from '../api/types';

const TYPO_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  // English duration/unit typos & shorthand
  [/\b(?:monghts|mongths|montsh|monhts|moths|mnths|mths|mos)\b/gi, 'months'],
  [/\b(?:monght|mongth|moth|mnth)\b/gi, 'month'],
  [/\b(?:wekks|weks|wkes|wks)\b/gi, 'weeks'],
  [/\b(?:wekk|wek)\b/gi, 'week'],
  [/\b(?:yeras|yers|yaers|yrs)\b/gi, 'years'],
  [/\b(?:yera|yaer)\b/gi, 'year'],
  // French / Portuguese duration typos
  [/\bmoiss\b/gi, 'mois'],
  [/\bsemianes\b/gi, 'semaines'],
  [/\bsemiane\b/gi, 'semaine'],
  [/\b(?:mesess|messes)\b/gi, 'meses'],
  // Common month typos
  [/\b(?:januray|janury|janauary)\b/gi, 'January'],
  [/\b(?:feburary|febuary|febraury)\b/gi, 'February'],
  [/\b(?:apirl|aprl)\b/gi, 'April'],
  [/\b(?:jully)\b/gi, 'July'],
  [/\b(?:agust|augsut)\b/gi, 'August'],
  [/\b(?:septmber|setember|septmeber)\b/gi, 'September'],
  [/\b(?:octber|ocotber)\b/gi, 'October'],
  [/\b(?:novmber|novemeber)\b/gi, 'November'],
  [/\b(?:decmber|decemeber)\b/gi, 'December'],
];

/**
 * Normalize common spelling typos, spacing slips, and shorthand in informal
 * candidate clarification answers (e.g. "5-6 monghts" -> "5-6 months").
 */
export function normalizeClarificationAnswer(raw: string): string {
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) {
    return '';
  }
  // Insert space between a digit and glued alphabetic unit (e.g. "6monghts" -> "6 monghts")
  text = text.replace(/(\d)([a-zA-ZÀ-ÿ]{3,})/g, '$1 $2');
  // Normalize tight numeric ranges like "5 - 6" -> "5-6"
  text = text.replace(/(\d)\s*[-–]\s*(\d)/g, '$1-$2');
  for (const [pattern, replacement] of TYPO_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  // Singularize "1 months" / "1 weeks" / "1 years"
  text = text
    .replace(/\b1\s+months\b/gi, '1 month')
    .replace(/\b1\s+weeks\b/gi, '1 week')
    .replace(/\b1\s+years\b/gi, '1 year');
  return text.trim();
}

/**
 * Write "or" for the slash between two possible start dates. The model read
 * "Jul/Aug 2027" as a period and wrote "available in July and August 2027".
 */
function spellOutStartDateChoice(answer: string): string {
  return answer.replace(/(\p{L}{3,}\.?(?:\s\d{4})?)\s*\/\s*(?=\p{L}{3,})/gu, '$1 or ');
}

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
      const answer = normalizeClarificationAnswer(answers[q.id] ?? '');
      const value =
        q.id === 'preferred_start_date' ? spellOutStartDateChoice(answer) : answer;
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
