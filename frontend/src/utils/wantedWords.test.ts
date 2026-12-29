import { describe, expect, it } from 'vitest';
import examples from '../../../tests/digest_words_examples.json';
import { MAX_WORDS, MAX_WORD_CHARS, findWordError, wordsIn } from './wantedWords';

const ERRORS = {
  comma: /on a line of its own, without commas\.$/,
  letters: /write a word with letters or numbers\.$/,
  twice: /says the same as line/,
};

describe('wordsIn', () => {
  it('reads one word or expression from each line', () => {
    expect(wordsIn('  summer   analyst \n\n\tC++\r\nétage ')).toEqual([
      'summer analyst',
      'C++',
      'étage',
    ]);
    expect(wordsIn(' \n ')).toEqual([]);
  });
});

describe('findWordError', () => {
  it.each(['', 'summer analyst\nC++\n機械学習', 'x'.repeat(MAX_WORD_CHARS)])('accepts %j', (text) => {
    expect(findWordError(text, ['sales'])).toBeUndefined();
  });

  it.each([
    ['quant, trading', 'Line 1: write each word or expression on a line of its own, without commas.'],
    ['quant\nrisk; trading', 'Line 2: write each word or expression on a line of its own, without commas.'],
    [`quant\n${'x'.repeat(MAX_WORD_CHARS + 1)}`, 'Line 2: use at most 60 characters.'],
    ['quant\n---', 'Line 2: write a word with letters or numbers.'],
    ['Développeur\ndeveloppeur', 'Line 2 says the same as line 1. Remove one of them.'],
    ['quant\nrisk\nQuant', 'Line 3 says the same as line 1. Remove one of them.'],
    [
      'risk\nSales',
      'Line 2: a word cannot always fit and never fit. Remove it from one of the two.',
    ],
    [
      Array.from({ length: MAX_WORDS + 1 }, (_, index) => `word ${index}`).join('\n'),
      'Use at most 30 lines.',
    ],
  ])('refuses %j', (text, error) => {
    expect(findWordError(text, ['sales'])).toBe(error);
  });
});

describe('the examples that the service is tested with, too', () => {
  it('knows the same limits', () => {
    expect({ words: MAX_WORDS, characters: MAX_WORD_CHARS }).toEqual(examples.limits);
  });

  it.each(examples.valid)('accepts %j', (typed, stored) => {
    const text = typed.join('\n');
    expect(findWordError(text)).toBeUndefined();
    expect(wordsIn(text)).toEqual(stored);
  });

  it.each(examples.invalid)('refuses $words', ({ words, error }) => {
    expect(findWordError(words.join('\n'))).toMatch(ERRORS[error as keyof typeof ERRORS]);
  });

  it.each(examples.empty)('leaves the empty line %j out', (line) => {
    expect(wordsIn(`quant\n${line}`)).toEqual(['quant']);
  });

  it.each(examples.bothLists)('compares both lists: $also and $never', ({ also, never, isRefused }) => {
    const error = findWordError(never.join('\n'), also);
    expect(error?.includes('cannot always fit and never fit') ?? false).toBe(isRefused);
  });
});
