import { describe, expect, it } from 'vitest';
import { richToBoldLetters, toBoldLetters } from './unicodeBold';

describe('bold letters', () => {
  it('replaces letters and digits and keeps accents, emojis and punctuation', () => {
    expect(toBoldLetters('Az 09')).toBe('𝗔𝘇 𝟬𝟵');
    expect(toBoldLetters('⚡ é!').normalize('NFD')).toBe('⚡ 𝗲\u0301!');
  });

  it('changes only the bold part of rich text', () => {
    expect(richToBoldLetters('*AB* c\n**d**')).toBe('𝗔𝗕 c\nd');
  });
});
