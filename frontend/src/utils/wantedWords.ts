/**
 * The words of a title that always fit, or never do, and the names of companies: each is entered
 * on its own. The service checks the same (`src/api/digest_wishes.py`), and
 * `tests/digest_words_examples.json` keeps both alike.
 */
export const MAX_WORDS = 30;
export const MAX_WORD_CHARS = 60;

/** A comma, a semicolon and a new line each end a word. */
const ENDS_WORD = /[,;\r\n]/;

/** Words are compared without capitals and accents, as titles are. */
const fold = (word: string): string =>
  word.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const isThere = (word: string, words: readonly string[]): boolean =>
  words.some((other) => fold(other) === fold(word));

/** The words of a text, without empty ones. */
export const splitWords = (text: string): string[] =>
  text
    .split(ENDS_WORD)
    .map((word) => word.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

/** Words that say the opposite, and how a sentence calls them. */
export interface OppositeWords {
  words: readonly string[];
  name: string;
}

/** Why a word cannot be one of `words`. */
function findProblem(
  word: string,
  words: readonly string[],
  opposite?: OppositeWords,
): string | undefined {
  if (word.length > MAX_WORD_CHARS) {
    return `Use at most ${MAX_WORD_CHARS} characters for each of them.`;
  }
  if (!/[\p{L}\p{N}]/u.test(word)) {
    return `“${word}” has no letters or numbers.`;
  }
  if (isThere(word, words)) {
    return `“${word}” is there already.`;
  }
  if (opposite && isThere(word, opposite.words)) {
    return `“${word}” is one of the ${opposite.name}. Remove it there first.`;
  }
  return words.length >= MAX_WORDS
    ? `There can be at most ${MAX_WORDS}. Remove one before you add another.`
    : undefined;
}

interface AddedWords {
  words: string[];
  /** What cannot be added, as it was typed. */
  rest: string;
  error?: string;
}

/** Adds what somebody typed or pasted to `words`, and says why something cannot be added. */
export function addWords(
  typed: string,
  words: readonly string[],
  opposite?: OppositeWords,
): AddedWords {
  const next = [...words];
  const wrong: { word: string; problem: string }[] = [];
  for (const word of splitWords(typed)) {
    const problem = findProblem(word, next, opposite);
    if (problem) {
      wrong.push({ word, problem });
    } else {
      next.push(word);
    }
  }
  return {
    words: next,
    rest: wrong.map(({ word }) => word).join(', '),
    error: wrong[0]?.problem,
  };
}
