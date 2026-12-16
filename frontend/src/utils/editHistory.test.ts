import { describe, expect, it } from 'vitest';
import {
  EDIT_COALESCE_MS,
  EditHistory,
  classifyInputType,
  getHistoryShortcut,
  type EditSnapshot,
} from './editHistory';

function snap(value: string, caret = value.length): EditSnapshot {
  return { value, selectionStart: caret, selectionEnd: caret };
}

describe('classifyInputType', () => {
  it('maps native input types to edit kinds and undo-step boundaries', () => {
    expect(classifyInputType('insertText', 'a')).toEqual({ kind: 'insert', breakGroup: false });
    expect(classifyInputType('insertText', ' ')).toEqual({ kind: 'insert', breakGroup: true });
    expect(classifyInputType('insertText')).toEqual({ kind: 'insert', breakGroup: false });
    expect(classifyInputType('insertCompositionText', 'é')).toEqual({ kind: 'insert', breakGroup: false });
    expect(classifyInputType('insertParagraph')).toEqual({ kind: 'insert', breakGroup: true });
    expect(classifyInputType('insertLineBreak')).toEqual({ kind: 'insert', breakGroup: true });
    expect(classifyInputType('insertFromPaste')).toEqual({ kind: 'paste', breakGroup: true });
    expect(classifyInputType('insertFromDrop')).toEqual({ kind: 'paste', breakGroup: true });
    expect(classifyInputType('deleteByCut')).toEqual({ kind: 'cut', breakGroup: true });
    expect(classifyInputType('deleteContentBackward')).toEqual({ kind: 'delete', breakGroup: false });
    expect(classifyInputType('deleteWordForward')).toEqual({ kind: 'delete', breakGroup: false });
    expect(classifyInputType('formatBold')).toEqual({ kind: 'format', breakGroup: true });
    expect(classifyInputType('historyUndo')).toEqual({ kind: 'other', breakGroup: true });
  });
});

describe('EditHistory', () => {
  it('coalesces a typing burst into one undo step and splits at word boundaries', () => {
    const history = new EditHistory();
    history.record(snap(''), 'insert', 0);
    history.record(snap('H'), 'insert', 100);
    history.record(snap('He'), 'insert', 200);
    // Space starts a new step that keeps the following word.
    history.record(snap('Hel'), 'insert', 300, true);
    history.record(snap('Hel '), 'insert', 400);

    expect(history.canUndo).toBe(true);
    expect(history.undo(snap('Hel w'))).toEqual(snap('Hel'));
    expect(history.undo(snap('Hel'))).toEqual(snap(''));
    expect(history.undo(snap(''))).toBeNull();
    expect(history.canUndo).toBe(false);
  });

  it('starts a new step after a pause or when switching between typing and deleting', () => {
    const history = new EditHistory();
    history.record(snap(''), 'insert', 0);
    history.record(snap('ab'), 'insert', EDIT_COALESCE_MS + 1);
    history.record(snap('abc'), 'delete', EDIT_COALESCE_MS + 50);
    history.record(snap('ab'), 'delete', EDIT_COALESCE_MS + 60);

    expect(history.undo(snap('a'))).toEqual(snap('abc'));
    expect(history.undo(snap('abc'))).toEqual(snap('ab'));
    expect(history.undo(snap('ab'))).toEqual(snap(''));
  });

  it('never coalesces formatting, paste or cut steps', () => {
    const history = new EditHistory();
    history.record(snap('a'), 'format', 0);
    history.record(snap('*a*'), 'format', 10);
    history.record(snap('a'), 'paste', 20);
    history.record(snap('ab'), 'cut', 30);
    expect(history.undo(snap(''))).toEqual(snap('ab'));
    expect(history.undo(snap('ab'))).toEqual(snap('a'));
    expect(history.undo(snap('a'))).toEqual(snap('*a*'));
    expect(history.undo(snap('*a*'))).toEqual(snap('a'));
  });

  it('skips duplicate snapshots, redoes undone steps and clears redo on a new edit', () => {
    const history = new EditHistory();
    history.record(snap('a'), 'paste', 0);
    history.record(snap('a'), 'paste', 10);
    expect(history.undo(snap('ab'))).toEqual(snap('a'));
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
    expect(history.redo(snap('a'))).toEqual(snap('ab'));
    expect(history.redo(snap('ab'))).toBeNull();

    history.undo(snap('ab'));
    history.record(snap('a'), 'insert', 20);
    expect(history.canRedo).toBe(false);
  });

  it('drops the oldest step beyond the limit and resets completely', () => {
    const history = new EditHistory(2);
    history.record(snap('1'), 'paste', 0);
    history.record(snap('2'), 'paste', 1);
    history.record(snap('3'), 'paste', 2);
    expect(history.undo(snap('4'))).toEqual(snap('3'));
    expect(history.undo(snap('3'))).toEqual(snap('2'));
    expect(history.undo(snap('2'))).toBeNull();

    history.reset();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});

describe('getHistoryShortcut', () => {
  const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...mods,
  });

  it('resolves Windows/Linux and macOS undo/redo chords', () => {
    expect(getHistoryShortcut(key('z', { ctrlKey: true }))).toBe('undo');
    expect(getHistoryShortcut(key('z', { metaKey: true }))).toBe('undo');
    expect(getHistoryShortcut(key('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo');
    expect(getHistoryShortcut(key('Z', { metaKey: true, shiftKey: true }))).toBe('redo');
    expect(getHistoryShortcut(key('y', { ctrlKey: true }))).toBe('redo');
  });

  it('ignores unrelated keys and modifier combinations', () => {
    expect(getHistoryShortcut(key('z'))).toBeNull();
    expect(getHistoryShortcut(key('z', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(getHistoryShortcut(key('y', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(getHistoryShortcut(key('b', { ctrlKey: true }))).toBeNull();
  });
});
