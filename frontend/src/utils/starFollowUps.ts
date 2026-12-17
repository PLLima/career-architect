/** Heading of the block of STAR follow-up questions appended to intake notes. */
export const STAR_FOLLOW_UP_HEADING = 'Follow-up details:';

export interface StarAnswerTemplate {
  /** Notes with a "Q: … / A: " line pair appended for every question. */
  text: string;
  /** Caret position right after the first "A: ", ready for typing. */
  caret: number;
}

/**
 * Append the draft's STAR follow-up questions to the intake notes as
 * question/answer pairs, so the user can fill in the missing results and
 * draft again. Questions already present in the notes are not repeated.
 */
export function appendStarAnswerTemplate(
  notes: string,
  questions: readonly string[],
): StarAnswerTemplate {
  const missing = questions.filter((question) => !notes.includes(`Q: ${question}`));
  if (missing.length === 0) {
    const firstAnswer = questions.length > 0 ? notes.indexOf(`Q: ${questions[0]}\nA: `) : -1;
    return {
      text: notes,
      caret:
        firstAnswer === -1
          ? notes.length
          : firstAnswer + `Q: ${questions[0]}\nA: `.length,
    };
  }
  const base = notes.trimEnd();
  const prefix = `${base ? `${base}\n\n` : ''}${STAR_FOLLOW_UP_HEADING}\n`;
  const pairs = missing.map((question) => `Q: ${question}\nA: `);
  return {
    text: prefix + pairs.join('\n'),
    caret: prefix.length + pairs[0].length,
  };
}
