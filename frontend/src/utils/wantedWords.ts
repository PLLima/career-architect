/** The words of a title that always fit, or never do: one on each line of a text field. */

export const MAX_WORDS = 30;
export const MAX_WORD_CHARS = 60;
export const MAX_WORDS_TEXT = (MAX_WORDS + 5) * (MAX_WORD_CHARS + 1);

/** Words are compared without capitals and accents, as titles are. */
const fold = (word: string): string =>
  word.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** The lines of a text, without the empty ones. */
export const wordsIn = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

/** What is wrong with the words of a text; `others` are those that say the opposite. */
export function findWordError(text: string, others: readonly string[] = []): string | undefined {
  const words = wordsIn(text);
  if (words.length > MAX_WORDS) {
    return `Use at most ${MAX_WORDS} lines.`;
  }
  for (const [index, word] of words.entries()) {
    const twin = words.findIndex((other) => fold(other) === fold(word));
    if (word.length > MAX_WORD_CHARS) {
      return `Line ${index + 1}: use at most ${MAX_WORD_CHARS} characters.`;
    }
    if (/[,;]/.test(word)) {
      return `Line ${index + 1}: write each word or expression on a line of its own, without commas.`;
    }
    if (!/[\p{L}\p{N}]/u.test(word)) {
      return `Line ${index + 1}: write a word with letters or numbers.`;
    }
    if (twin < index) {
      return `Line ${index + 1} says the same as line ${twin + 1}. Remove one of them.`;
    }
    if (others.some((other) => fold(other) === fold(word))) {
      return `Line ${index + 1}: a word cannot always fit and never fit. Remove it from one of the two.`;
    }
  }
  return undefined;
}
