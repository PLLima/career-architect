import { describe, expect, it } from 'vitest';
import examples from '../../../tests/digest_words_examples.json';
import { MAX_WORDS, MAX_WORD_CHARS, addWords, splitWords } from './wantedWords';

const NEVER = { words: ['sales', 'Développeur'], name: 'words that never fit' };

describe('splitWords', () => {
  it('ends a word at a comma, a semicolon and a new line', () => {
    expect(splitWords('  summer   analyst, C++;étage \n\n\tR&D\r\n')).toEqual([
      'summer analyst',
      'C++',
      'étage',
      'R&D',
    ]);
    expect(splitWords(' , \n;')).toEqual([]);
  });
});

describe('addWords', () => {
  it('adds words at the end, and leaves nothing of them', () => {
    expect(addWords('risk, C++', ['quant'], NEVER)).toEqual({
      words: ['quant', 'risk', 'C++'],
      rest: '',
      error: undefined,
    });
  });

  it.each([
    ['---', '“---” has no letters or numbers.'],
    ['QUANT', '“QUANT” is there already.'],
    ['Sales', '“Sales” is one of the words that never fit. Remove it there first.'],
    ['developpeur', '“developpeur” is one of the words that never fit. Remove it there first.'],
    ['x'.repeat(MAX_WORD_CHARS + 1), 'Use at most 60 characters for each of them.'],
  ])('leaves %j as it was typed, and says why', (typed, error) => {
    expect(addWords(typed, ['quant'], NEVER)).toEqual({ words: ['quant'], rest: typed, error });
  });

  it('adds what is right of a pasted list, and says what is wrong with the rest', () => {
    expect(addWords('risk\n---\nquant\ntrading', ['quant'])).toEqual({
      words: ['quant', 'risk', 'trading'],
      rest: '---, quant',
      error: '“---” has no letters or numbers.',
    });
  });

  it('adds no more than can be stored', () => {
    const typed = Array.from({ length: MAX_WORDS + 2 }, (_, index) => `word ${index}`).join(',');
    const { words, rest, error } = addWords(typed, []);
    expect(words).toHaveLength(MAX_WORDS);
    expect(rest).toBe('word 30, word 31');
    expect(error).toBe('There can be at most 30. Remove one before you add another.');
  });
});

describe('the examples that the service is tested with, too', () => {
  it('knows the same limits', () => {
    expect({ words: MAX_WORDS, characters: MAX_WORD_CHARS }).toEqual(examples.limits);
  });

  it.each(examples.valid)('accepts %j', (typed, stored) => {
    expect(addWords(typed.join('\n'), [])).toEqual({ words: stored, rest: '', error: undefined });
  });

  it.each(examples.invalid)('stores nothing wrong of $words', ({ words, error }) => {
    const added = addWords(words.join('\n'), []);
    // A comma is no mistake here: it ends a word, which the service gets on its own.
    expect(added.error === undefined).toBe(error === 'comma');
    expect(added.words.filter((word) => /[,;]/.test(word))).toEqual([]);
  });

  it.each(examples.empty)('leaves the empty word %j out', (word) => {
    expect(addWords(word, ['quant'])).toEqual({ words: ['quant'], rest: '', error: undefined });
  });

  it.each(examples.bothLists)('compares both lists: $also and $never', ({ also, never, isRefused }) => {
    const { error } = addWords(never.join('\n'), [], { words: also, name: 'words' });
    expect(error !== undefined).toBe(isRefused);
  });
});
