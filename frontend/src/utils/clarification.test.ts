import { describe, expect, it } from 'vitest';
import {
  clarificationBlockOf,
  formatClarificationBlock,
  mergeClarificationsIntoJd,
  normalizeClarificationAnswer,
  splitClarifications,
} from './clarification';

describe('clarification normalization', () => {
  it('auto-normalizes spelling typos, glued numbers, and spacing in informal answers', () => {
    expect(normalizeClarificationAnswer('5-6 monghts')).toBe('5-6 months');
    expect(normalizeClarificationAnswer('  5 - 6mongths  ')).toBe('5-6 months');
    expect(normalizeClarificationAnswer('1 monghts')).toBe('1 month');
    expect(normalizeClarificationAnswer('12 wekks starting Septmber 2027')).toBe(
      '12 weeks starting September 2027',
    );
    // Preserves valid French month names untouched
    expect(normalizeClarificationAnswer('octobre 2027, 6 mois')).toBe(
      'octobre 2027, 6 mois',
    );
  });

  it('formats normalized answers into a [Candidate Clarifications] block', () => {
    const block = formatClarificationBlock(
      [
        {
          id: 'preferred_duration',
          label: 'Target Duration',
          question: 'What duration?',
          placeholder: '',
          suggested_default: '',
          multiline: false,
        },
      ],
      { preferred_duration: '5-6 monghts' },
    );
    expect(block).toBe('[Candidate Clarifications]\n- Target Duration: 5-6 months');

    // Empty inputs & mergeClarificationsIntoJd edge branches
    expect(normalizeClarificationAnswer('   ')).toBe('');
    expect(formatClarificationBlock([], {})).toBe('');
    expect(mergeClarificationsIntoJd('Base JD', '')).toBe('Base JD');
    expect(mergeClarificationsIntoJd('', '[Candidate Clarifications]\n- X: Y')).toBe(
      '[Candidate Clarifications]\n- X: Y',
    );
    expect(
      mergeClarificationsIntoJd('Base JD', '[Candidate Clarifications]\n- X: Y'),
    ).toBe('Base JD\n\n[Candidate Clarifications]\n- X: Y');
  });

  it.each([
    ['Jul/Aug 2027', 'Jul or Aug 2027'],
    ['July 2027 / August 2027', 'July 2027 or August 2027'],
    ['juil./août 2027', 'juil. or août 2027'],
    ['jul/ago/set 2027', 'jul or ago or set 2027'],
    ['01/07/2027', '01/07/2027'],
    ['01/Jul/2027', '01/Jul/2027'],
    ['July or August 2027', 'July or August 2027'],
  ])('sends the start date %s as a choice, never as a period', (typed, sent) => {
    const question = (id: string) => ({
      id,
      label: id,
      question: '',
      placeholder: '',
      suggested_default: '',
      multiline: false,
    });
    expect(
      formatClarificationBlock(
        [question('preferred_start_date'), question('role_motivation')],
        { preferred_start_date: typed, role_motivation: 'C++/Rust and AI/ML work' },
      ),
    ).toBe(
      `[Candidate Clarifications]\n- preferred_start_date: ${sent}\n- role_motivation: C++/Rust and AI/ML work`,
    );
  });
});

describe('the answers in the text of a posting', () => {
  it('are told apart from it, and written the same way', () => {
    const answers = [
      { question: 'Start Date', answer: 'March 2027' },
      { question: 'Why this company?', answer: 'Its engines: they fly.' },
    ];
    const text = mergeClarificationsIntoJd('Build engines.', clarificationBlockOf(answers));
    expect(splitClarifications(text)).toEqual({ description: 'Build engines.', answers });
    expect(clarificationBlockOf([])).toBe('');
  });

  it('are the latest ones, and nothing after them is lost', () => {
    const text = [
      'Build engines.',
      '',
      '[Candidate Clarifications]',
      '- Start Date: March',
      '- not an answer',
      'Benefits: lunch.',
      '[Candidate Clarifications]',
      '- Start Date: April',
    ].join('\n');
    expect(splitClarifications(text)).toEqual({
      description: 'Build engines.\n\n- not an answer\nBenefits: lunch.',
      answers: [{ question: 'Start Date', answer: 'April' }],
    });
    expect(splitClarifications('')).toEqual({ description: '', answers: [] });
  });
});
