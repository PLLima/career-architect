import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { loadStoredObject } from '../utils/storedRecord';
import { keptDraftOf, useKeptDraft } from './useKeptDraft';

const KEY = 'kept-draft-test';
const SAVED = {
  name: 'Ada',
  links: { site: 'https://ada.dev', code: '' },
  pages: null as number | null,
  tags: ['math'],
};

const open = (options: Partial<Parameters<typeof useKeptDraft<typeof SAVED>>[0]> = {}) =>
  renderHook(() => useKeptDraft({ key: KEY, kind: 'person', id: 'p-1', usual: SAVED, ...options }));

const kept = (record: object) => window.localStorage.setItem(KEY, JSON.stringify(record));

describe('useKeptDraft', () => {
  it('keeps every change at once, and nothing once it is undone, saved or dropped', () => {
    const { result } = open();
    expect(result.current).toMatchObject({ draft: SAVED, isChanged: false, isRestored: false });
    act(() => result.current.edit({ name: 'Ada L.' }));
    act(() => result.current.edit((now) => ({ links: { ...now.links, code: 'x' } })));
    expect(result.current.isChanged).toBe(true);
    // Only what was changed, down to the single value.
    expect(loadStoredObject(KEY)).toEqual({
      kind: 'person',
      id: 'p-1',
      draft: { name: 'Ada L.', links: { code: 'x' } },
    });
    act(() => result.current.edit(SAVED));
    expect(keptDraftOf(KEY)).toBeNull();
    act(() => result.current.edit({ tags: [] }));
    act(() => result.current.forget());
    expect(keptDraftOf(KEY)).toBeNull();
  });

  it('brings the changes back on top of what is saved by now', () => {
    const { result, unmount } = open();
    act(() => result.current.edit({ pages: 2, links: { ...SAVED.links, code: 'x' } }));
    unmount();
    const now = { ...SAVED, name: 'Ada King', links: { site: 'https://ada.king', code: '' } };
    const again = open({ usual: now });
    expect(again.result.current.isRestored).toBe(true);
    expect(again.result.current.draft).toEqual({
      ...now,
      pages: 2,
      links: { site: 'https://ada.king', code: 'x' },
    });
  });

  it('leaves the changes of another form alone', () => {
    kept({ kind: 'person', id: 'p-2', draft: { name: 'Grace' } });
    const { result } = open();
    expect(result.current.isRestored).toBe(false);
    expect(keptDraftOf(KEY)).toEqual({ kind: 'person', id: 'p-2' });
  });

  it('leaves out a field the form no longer has, and brings the others back', () => {
    kept({ kind: 'person', id: 'p-1', draft: { name: 'Ada L.', age: '36' } });
    const { result } = open();
    expect(result.current).toMatchObject({ draft: { ...SAVED, name: 'Ada L.' }, isRestored: true });
    expect(loadStoredObject(KEY).draft).toEqual({ name: 'Ada L.' });
  });

  it.each([
    ['another type', { name: 3 }],
    ['a list where a text was', { name: ['Ada'] }],
    ['an object in a list of texts', { tags: [{ a: 1 }] }],
    ['a text where a list was', { tags: 'math' }],
    ['a text where an object was', { links: 'x' }],
    ['an object where a number was', { pages: {} }],
    ['only a value the form does not have', { age: '36' }],
    ['no values at all', null],
  ])('ignores %s', (_what, draft) => {
    kept({ kind: 'person', id: 'p-1', draft });
    const { result } = open();
    expect(result.current).toMatchObject({ draft: SAVED, isRestored: false });
    expect(keptDraftOf(KEY)).toBeNull();
  });

  it('takes any value for a form that copes with it', () => {
    kept({ kind: 'person', id: 'p-1', draft: { age: { years: 36 }, name: null } });
    const { result } = open({ takesAnything: true });
    expect(result.current.draft).toEqual({ ...SAVED, age: { years: 36 }, name: null });
  });

  it('starts with values that are not saved yet, and keeps them right away', () => {
    kept({ kind: 'person', id: 'p-1', draft: { name: 'Old' } });
    const { result } = open({ start: { ...SAVED, name: 'Merged' } });
    expect(result.current).toMatchObject({ isChanged: true, isRestored: false });
    expect(loadStoredObject(KEY).draft).toEqual({ name: 'Merged' });
  });

  it('brings a list with lists in it back, if the form can show it', () => {
    const places = [{ country: 'France', regions: ['Occitanie'] }];
    const usual = { places: [] as typeof places };
    const openPlaces = () =>
      renderHook(() =>
        useKeptDraft({
          key: KEY,
          kind: 'places',
          id: '',
          usual,
          isReadable: ({ places: all }) => all.every(({ regions }) => Array.isArray(regions)),
        }),
      );
    kept({ kind: 'places', id: '', draft: { places } });
    expect(openPlaces().result.current).toMatchObject({ draft: { places }, isRestored: true });
    kept({ kind: 'places', id: '', draft: { places: [{ country: 'France' }] } });
    expect(openPlaces().result.current).toMatchObject({ draft: usual, isRestored: false });
  });

  it('goes on from what was saved in a form that stays open', () => {
    kept({ kind: 'person', id: 'p-1', draft: { name: 'Ada L.' } });
    const { result } = open();
    const sent = result.current.draft;
    const saved = { ...sent, name: 'Ada Lovelace' };
    act(() => result.current.settle(sent, saved));
    expect(result.current).toMatchObject({ draft: saved, isChanged: false, isRestored: false });
    expect(keptDraftOf(KEY)).toBeNull();
    // What was typed while it was saved is not lost.
    act(() => result.current.edit({ pages: 3 }));
    act(() => result.current.settle(saved, { ...saved, name: 'A. Lovelace' }));
    expect(result.current).toMatchObject({ draft: { ...saved, pages: 3 }, isChanged: true });
    act(() => result.current.discard());
    expect(result.current).toMatchObject({ draft: { name: 'A. Lovelace', pages: null } });
    expect(keptDraftOf(KEY)).toBeNull();
  });

  it('keeps nothing without a place for it', () => {
    const { result } = open({ key: null });
    act(() => result.current.edit({ name: 'Ada L.' }));
    act(() => result.current.forget());
    expect(result.current.draft.name).toBe('Ada L.');
    expect(window.localStorage).toHaveLength(0);
  });
});
