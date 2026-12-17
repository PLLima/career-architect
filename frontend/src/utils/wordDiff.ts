/** One run of a word diff: kept, added (only in the new text) or removed. */
export interface DiffSegment {
  text: string;
  type: 'same' | 'added' | 'removed';
}

/** Longest inputs diffed word by word; longer ones are shown as replaced whole. */
const MAX_DIFF_TOKENS = 1500;

const tokenize = (text: string) => text.split(/(\s+)/).filter((token) => token !== '');

function pushSegment(segments: DiffSegment[], text: string, type: DiffSegment['type']) {
  const last = segments[segments.length - 1];
  if (last?.type === type) {
    last.text += text;
  } else {
    segments.push({ text, type });
  }
}

/**
 * Word-level diff of `previous` → `next` (whitespace kept), from their
 * longest common subsequence, so a changed block can show what changed
 * since it was last copied.
 */
export function diffWords(previous: string, next: string): DiffSegment[] {
  const a = tokenize(previous);
  const b = tokenize(next);
  if (a.length > MAX_DIFF_TOKENS || b.length > MAX_DIFF_TOKENS) {
    const segments: DiffSegment[] = [];
    if (previous) {
      segments.push({ text: previous, type: 'removed' });
    }
    if (next) {
      segments.push({ text: next, type: 'added' });
    }
    return segments;
  }
  // lengths[i][j]: LCS length of a[i..] and b[j..].
  const lengths = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i][j] =
        a[i] === b[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const segments: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pushSegment(segments, a[i], 'same');
      i += 1;
      j += 1;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      pushSegment(segments, a[i], 'removed');
      i += 1;
    } else {
      pushSegment(segments, b[j], 'added');
      j += 1;
    }
  }
  for (; i < a.length; i += 1) {
    pushSegment(segments, a[i], 'removed');
  }
  for (; j < b.length; j += 1) {
    pushSegment(segments, b[j], 'added');
  }
  return segments;
}
