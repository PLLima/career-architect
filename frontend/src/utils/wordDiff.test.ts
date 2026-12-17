import { describe, expect, it } from 'vitest';
import { diffWords } from './wordDiff';

describe('diffWords', () => {
  it('marks added and removed words and keeps the rest', () => {
    expect(diffWords('Built a fast engine', 'Built a faster engine today')).toEqual([
      { text: 'Built a ', type: 'same' },
      { text: 'fast', type: 'removed' },
      { text: 'faster', type: 'added' },
      { text: ' engine', type: 'same' },
      { text: ' today', type: 'added' },
    ]);
  });

  it('handles empty sides and identical texts', () => {
    expect(diffWords('', 'New text')).toEqual([{ text: 'New text', type: 'added' }]);
    expect(diffWords('Old text', '')).toEqual([{ text: 'Old text', type: 'removed' }]);
    expect(diffWords('Same', 'Same')).toEqual([{ text: 'Same', type: 'same' }]);
    expect(diffWords('', '')).toEqual([]);
  });

  it('shows very long texts as replaced whole', () => {
    const long = 'word '.repeat(1600);
    expect(diffWords(long, 'short')).toEqual([
      { text: long, type: 'removed' },
      { text: 'short', type: 'added' },
    ]);
    expect(diffWords('', long)).toEqual([{ text: long, type: 'added' }]);
  });
});
