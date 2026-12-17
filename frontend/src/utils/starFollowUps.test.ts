import { describe, expect, it } from 'vitest';
import { STAR_FOLLOW_UP_HEADING, appendStarAnswerTemplate } from './starFollowUps';

describe('appendStarAnswerTemplate', () => {
  it('appends question/answer pairs and puts the caret on the first answer', () => {
    const { text, caret } = appendStarAnswerTemplate('Built a simulator.  \n', [
      'How fast was it?',
      'How many users?',
    ]);
    expect(text).toBe(
      `Built a simulator.\n\n${STAR_FOLLOW_UP_HEADING}\nQ: How fast was it?\nA: \nQ: How many users?\nA: `,
    );
    expect(text.slice(0, caret).endsWith('Q: How fast was it?\nA: ')).toBe(true);
  });

  it('starts a block in empty notes and skips questions already added', () => {
    const first = appendStarAnswerTemplate('', ['How fast was it?']);
    expect(first.text).toBe(`${STAR_FOLLOW_UP_HEADING}\nQ: How fast was it?\nA: `);

    const answered = `${first.text}3x faster`;
    const again = appendStarAnswerTemplate(answered, ['How fast was it?']);
    expect(again.text).toBe(answered);
    expect(answered.slice(0, again.caret).endsWith('A: ')).toBe(true);

    const extra = appendStarAnswerTemplate(answered, ['How fast was it?', 'Who used it?']);
    expect(extra.text).toBe(`${answered}\n\n${STAR_FOLLOW_UP_HEADING}\nQ: Who used it?\nA: `);
  });

  it('keeps the notes and moves the caret to the end without a usable answer slot', () => {
    expect(appendStarAnswerTemplate('Notes', [])).toEqual({ text: 'Notes', caret: 5 });
    const edited = 'Q: How fast was it? (answered above)';
    expect(appendStarAnswerTemplate(edited, ['How fast was it?'])).toEqual({
      text: edited,
      caret: edited.length,
    });
  });
});
