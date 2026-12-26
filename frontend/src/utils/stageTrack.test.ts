import { describe, expect, it } from 'vitest';
import type { Stage } from '../api/applicationTypes';
import { STAGES } from './applicationStatus';
import {
  PRESET_KEYS,
  STAGE_ORDERS,
  expectedOrder,
  isPossibleOrder,
  isSameOrder,
  stageTrack,
} from './stageTrack';

const STAGE_OF: Record<string, Stage> = {
  P: 'preparation',
  D: 'documents',
  T: 'assessment',
  I: 'interview',
  C: 'checks',
  O: 'offer',
};
const LETTER_OF = Object.fromEntries(
  Object.entries(STAGE_OF).map(([letter, stage]) => [stage, letter]),
);
const read = (letters: string): Stage[] =>
  letters.split(' ').filter(Boolean).map((letter) => STAGE_OF[letter]);

/** A row as text: `I*` is where it stands, `[T]` was skipped, `(O)` is ahead, `O+` received. */
const drawn = (history: string, order: readonly Stage[] = []) =>
  stageTrack(
    read(history).map((stage) => ({ stage })),
    order,
  )
    .map(({ stage, look }) => {
      const letter = LETTER_OF[stage];
      return {
        passed: letter,
        current: `${letter}*`,
        received: `${letter}+`,
        skipped: `[${letter}]`,
        coming: `(${letter})`,
      }[look];
    })
    .join(' ');

describe('the row of stages', () => {
  it.each([
    // An ordinary application, from the first document to the answer.
    ['P', 'P* (D) (T) (I) (O)'],
    ['P D', 'P D* (T) (I) (O)'],
    ['P D T', 'P D T* (I) (O)'],
    ['P D I', 'P D [T] I* (O)'],
    ['P D I I', 'P D [T] I* (O)'],
    ['P D I O', 'P D [T] I O*'],
    ['P D O O', 'P D [T] [I] O*'],
    // The test came after the interview, and then another interview.
    ['P D I T', 'P D I T* (O)'],
    ['P D I T I', 'P D T I* (O)'],
    // More was asked for.
    ['P D I D', 'P I D* (T) (O)'],
    // Checks that nobody expected, before an offer and after it.
    ['P D C', 'P D C* (T) (I) (O)'],
    ['P D I O C', 'P D [T] I C* O+'],
    ['P D I O C O', 'P D [T] I C O*'],
    // The offer came without them, so they are not still to come.
    ['P D O C', 'P D [T] [I] C* O+'],
    // The documents came later, also when the app heard of the position before.
    ['T', 'T* (P) (D) (I) (O)'],
    ['T P', 'T P* (D) (I) (O)'],
    ['T P D C', 'T P D C* (I) (O)'],
    ['P T', 'P T* (D) (I) (O)'],
    ['P T P D', 'T P D* (I) (O)'],
    ['P T O', 'P T [D] [I] O*'],
    ['I', 'I* (P) (D) (O)'],
    ['I I O P D', 'I P D* O+'],
    // Not one step is known.
    ['', '(P) (D) (T) (I) (O)'],
  ])('of %s is %s', (history, row) => {
    expect(drawn(history)).toBe(row);
  });

  it.each([
    ['checks', 'P D T', 'P D T* (I) (C) (O)'],
    ['checks', 'P D I O C', 'P D [T] I C* O+'],
    ['interview_test', 'P D T', 'P D [I] T* (O)'],
    ['test_first', 'P', '[T] P* (D) (I) (O)'],
    ['test_first', 'P D I', '[T] P D I* (O)'],
    ['interview_first', 'I I O P D', 'I P D* O+'],
    ['no_interview', 'P D C', 'P D [T] C* (O)'],
    ['no_interview', 'P D I', 'P D I* (T) (C) (O)'],
    ['usual', 'T P', 'T P* (D) (I) (O)'],
  ] as const)('in the order "%s" of %s is %s', (preset, history, row) => {
    expect(drawn(history, STAGE_ORDERS[preset].stages)).toBe(row);
  });

  it('has every stage once, where it stands, and the offer last, whatever happened', () => {
    const orders = [[], ...PRESET_KEYS.map((key) => STAGE_ORDERS[key].stages)];
    const histories = STAGES.flatMap((a) =>
      STAGES.flatMap((b) => STAGES.flatMap((c) => STAGES.map((d) => [a, b, c, d]))),
    );
    for (const history of histories) {
      for (const order of orders) {
        const row = stageTrack(
          history.map((stage) => ({ stage })),
          order,
        );
        const stages = row.map(({ stage }) => stage);
        expect(new Set(stages).size).toBe(stages.length);
        expect(stages.at(-1)).toBe('offer');
        expect(row.filter(({ look }) => look === 'current')).toEqual([
          { stage: history[3], look: 'current' },
        ]);
        expect(history.every((stage) => stages.includes(stage))).toBe(true);
        const reached = row.findIndex(({ look }) => look === 'current');
        expect(row.slice(0, reached).some(({ look }) => look === 'coming')).toBe(false);
        expect(row.slice(reached).some(({ look }) => look === 'skipped')).toBe(false);
      }
    }
  });
});

describe('the order of the stages', () => {
  it('is possible in every one that can be chosen', () => {
    for (const key of PRESET_KEYS) {
      expect(isPossibleOrder(STAGE_ORDERS[key].stages), key).toBe(true);
    }
    expect(new Set(PRESET_KEYS.map((key) => STAGE_ORDERS[key].stages.join())).size).toBe(
      PRESET_KEYS.length,
    );
  });

  it.each(['', 'P D', 'P O', 'D P O', 'P D O I', 'P P D O', 'P D T T O', 'D O'])(
    'cannot be "%s"',
    (letters) => {
      expect(isPossibleOrder(read(letters))).toBe(false);
      // One that cannot be read is like none.
      expect(expectedOrder([], read(letters))).toBe(STAGE_ORDERS.usual.stages);
    },
  );

  it('is the chosen one, or what the first step shows', () => {
    const own = read('P C D O');
    expect(expectedOrder([{ stage: 'assessment' }], own)).toBe(own);
    expect(isSameOrder(own, read('P C D O'))).toBe(true);
    expect(isSameOrder(own, read('P D C O'))).toBe(false);
    expect(isPossibleOrder(['preparation', 'documents', 'trial' as Stage, 'offer'])).toBe(false);
  });
});
