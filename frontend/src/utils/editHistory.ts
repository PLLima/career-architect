/**
 * Framework-free undo/redo history for custom editors (e.g. the Career
 * Database `RichTextEditor`) whose DOM is rewritten on every formatting pass,
 * which breaks the browser's native contenteditable undo stack.
 */

export type EditKind = 'insert' | 'delete' | 'format' | 'paste' | 'cut' | 'other';

export interface EditSnapshot {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Typing pauses longer than this start a new undo step. */
export const EDIT_COALESCE_MS = 1000;
/** Oldest steps are dropped beyond this many entries. */
export const MAX_EDIT_HISTORY = 200;

const COALESCIBLE_KINDS: ReadonlySet<EditKind> = new Set(['insert', 'delete']);

/**
 * Map a native `InputEvent.inputType` to an {@link EditKind} and decide whether
 * it should start a new undo step (word boundaries and line breaks do).
 */
export function classifyInputType(
  inputType: string,
  data: string | null = null,
): { kind: EditKind; breakGroup: boolean } {
  if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
    return { kind: 'paste', breakGroup: true };
  }
  if (inputType === 'deleteByCut') {
    return { kind: 'cut', breakGroup: true };
  }
  if (inputType === 'insertParagraph' || inputType === 'insertLineBreak') {
    return { kind: 'insert', breakGroup: true };
  }
  if (inputType.startsWith('insert')) {
    return { kind: 'insert', breakGroup: /^\s+$/.test(data ?? '') };
  }
  if (inputType.startsWith('delete')) {
    return { kind: 'delete', breakGroup: false };
  }
  if (inputType.startsWith('format')) {
    return { kind: 'format', breakGroup: true };
  }
  return { kind: 'other', breakGroup: true };
}

/**
 * Linear undo/redo stack. Callers `record()` the snapshot taken *before* each
 * edit; consecutive typing or deleting bursts collapse into a single step.
 */
export class EditHistory {
  private past: EditSnapshot[] = [];
  private future: EditSnapshot[] = [];
  private lastKind: EditKind | null = null;
  private lastAt = 0;

  constructor(
    private readonly limit: number = MAX_EDIT_HISTORY,
    private readonly coalesceMs: number = EDIT_COALESCE_MS,
  ) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  record(
    before: EditSnapshot,
    kind: EditKind,
    now: number,
    breakGroup = false,
  ): void {
    const top = this.past[this.past.length - 1];
    const coalesce =
      top !== undefined &&
      !breakGroup &&
      COALESCIBLE_KINDS.has(kind) &&
      kind === this.lastKind &&
      now - this.lastAt <= this.coalesceMs;
    this.lastKind = kind;
    this.lastAt = now;
    this.future = [];
    if (coalesce || (top !== undefined && top.value === before.value)) {
      return;
    }
    this.past.push(before);
    if (this.past.length > this.limit) {
      this.past.shift();
    }
  }

  undo(current: EditSnapshot): EditSnapshot | null {
    const target = this.past.pop();
    if (!target) {
      return null;
    }
    this.future.push(current);
    this.lastKind = null;
    return target;
  }

  redo(current: EditSnapshot): EditSnapshot | null {
    const target = this.future.pop();
    if (!target) {
      return null;
    }
    this.past.push(current);
    this.lastKind = null;
    return target;
  }

  reset(): void {
    this.past = [];
    this.future = [];
    this.lastKind = null;
    this.lastAt = 0;
  }
}

/**
 * Resolve a keyboard shortcut to an undo/redo command across platforms:
 * `Ctrl+Z` / `Cmd+Z` undo; `Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y` redo.
 */
export function getHistoryShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey?: boolean;
}): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null;
  }
  const key = event.key.toLowerCase();
  if (key === 'z') {
    return event.shiftKey ? 'redo' : 'undo';
  }
  if (key === 'y' && !event.shiftKey) {
    return 'redo';
  }
  return null;
}
