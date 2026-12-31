import { expect, it } from 'vitest';
import { countOf } from './countOf';

it('puts the noun in agreement with its count', () => {
  expect(countOf(1, 'error')).toBe('1 error');
  expect(countOf(0, 'error')).toBe('0 errors');
  expect(countOf(2, 'entry', 'entries')).toBe('2 entries');
  expect(countOf(3600, 'list')).toBe('3,600 lists');
  expect(countOf(13600, 'page')).toBe('13,600 pages');
});
