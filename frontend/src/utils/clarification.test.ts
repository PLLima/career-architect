import { describe, expect, it } from 'vitest';
import {
  formatClarificationBlock,
  normalizeClarificationAnswer,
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
  });
});
