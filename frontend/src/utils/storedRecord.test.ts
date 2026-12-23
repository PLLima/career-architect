import { afterEach, describe, expect, it } from 'vitest';
import { loadStoredRecord, saveStoredRecord, sessionStore } from './storedRecord';

const isNumber = (value: unknown): value is number => typeof value === 'number';

describe('storedRecord', () => {
  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('keeps a record and drops values of another shape', () => {
    saveStoredRecord('k', { a: 1, b: 'x' });
    expect(loadStoredRecord('k', isNumber)).toEqual({ a: 1 });
    expect(loadStoredRecord('k', isNumber, sessionStore())).toEqual({});
  });

  it('removes the record when there is nothing left to keep', () => {
    saveStoredRecord('k', { a: 1 });
    saveStoredRecord('k', null);
    expect(window.localStorage.getItem('k')).toBeNull();
  });

  it('starts empty when the stored text is missing, broken or not a record', () => {
    for (const stored of ['{oops', '[1]', 'null', '3']) {
      window.localStorage.setItem('k', stored);
      expect(loadStoredRecord('k', isNumber)).toEqual({});
    }
    expect(loadStoredRecord('missing', isNumber)).toEqual({});
    expect(loadStoredRecord('k', isNumber, null)).toEqual({});
  });

  it('never fails when storage refuses to save', () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    expect(() => saveStoredRecord('k', { a: 1 }, full)).not.toThrow();
    expect(() => saveStoredRecord('k', { a: 1 }, null)).not.toThrow();
  });
});
