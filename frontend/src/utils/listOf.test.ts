import { describe, expect, it } from 'vitest';
import { listOf } from './listOf';

describe('listOf', () => {
  it('lists items with a serial comma', () => {
    expect(listOf([])).toBe('');
    expect(listOf(['EN'])).toBe('EN');
    expect(listOf(['Resume', 'Cover Letter'])).toBe('Resume and Cover Letter');
    expect(listOf(['EN', 'FR', 'PT-BR'])).toBe('EN, FR, and PT-BR');
  });
});
