import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyStatus, loadCopiedSnapshot, rememberCopied, snapshotKey } from './linkedinSnapshot';

describe('linkedinSnapshot', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('remembers copied text per language, block and field', () => {
    const key = snapshotKey('fr', 'experiences:e1', 'description');
    expect(key).toBe('fr:experiences:e1:description');
    expect(copyStatus({}, key, 'Text')).toBe('new');
    const snapshot = rememberCopied(loadCopiedSnapshot(), key, 'Text');
    expect(copyStatus(snapshot, key, 'Text')).toBe('copied');
    expect(copyStatus(snapshot, key, 'Text v2')).toBe('changed');
    expect(loadCopiedSnapshot()).toEqual({ [key]: 'Text' });
  });

  it('ignores unreadable or malformed storage', () => {
    window.localStorage.setItem('career-architect:linkedin-copied:v1', '{oops');
    expect(loadCopiedSnapshot()).toEqual({});
    window.localStorage.setItem('career-architect:linkedin-copied:v1', '[1]');
    expect(loadCopiedSnapshot()).toEqual({});
    window.localStorage.setItem('career-architect:linkedin-copied:v1', 'null');
    expect(loadCopiedSnapshot()).toEqual({});
    window.localStorage.setItem('career-architect:linkedin-copied:v1', '{"a":"x","b":2}');
    expect(loadCopiedSnapshot()).toEqual({ a: 'x' });
    expect(loadCopiedSnapshot(null)).toEqual({});
  });

  it('keeps the snapshot in memory when storage refuses to save', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(rememberCopied({ a: '1' }, 'b', '2', storage)).toEqual({ a: '1', b: '2' });
    expect(rememberCopied({}, 'c', '3', null)).toEqual({ c: '3' });
  });
});
