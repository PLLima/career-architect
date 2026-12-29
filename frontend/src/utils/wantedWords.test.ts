import { describe, expect, it } from 'vitest';
import { MAX_WORDS, MAX_WORD_CHARS, findWordError, wordsIn } from './wantedWords';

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
