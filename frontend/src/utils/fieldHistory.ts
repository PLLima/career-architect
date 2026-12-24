/**
 * Undo and redo for every plain text field of the app, present and future.
 *
 * The system's own undo is missing on Linux, and where it exists it does not follow the
 * changes React and the app make to a field (a corrected link, a cleared form). One listener
 * on the document therefore keeps an {@link EditHistory} per field: typing bursts are one
 * step, a change made by the app is a step of its own, and the caret comes back too.
 *
 * - `Ctrl+Z` / `Cmd+Z`: undo
 * - `Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y`: redo
 *
 * Editors with a history of their own (rich text, LaTeX) handle these keys first.
 */
import {
  EditHistory,
  type EditSnapshot,
  classifyInputType,
  getHistoryShortcut,
} from './editHistory';

export type TextField = HTMLTextAreaElement | HTMLInputElement;

interface FieldState {
  history: EditHistory;
  /** The field as it was before the next edit: its text and the caret or selection. */
  last: EditSnapshot;
}

const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel']);
const states = new WeakMap<TextField, FieldState>();
/** The field an undo or a redo is being written to. */
let restoring: TextField | null = null;

function textFieldOf({ target }: Event): TextField | null {
  const isTextField =
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && TEXT_TYPES.has(target.type));
  return isTextField && !target.readOnly && !target.disabled ? target : null;
}

function snapshotOf(field: TextField): EditSnapshot {
  const end = field.value.length;
  return {
    value: field.value,
    selectionStart: field.selectionStart ?? end,
    selectionEnd: field.selectionEnd ?? end,
  };
}

/** The history of `field`, with what the app changed since the last edit as a step. */
export function syncFieldHistory(field: TextField): FieldState {
  let state = states.get(field);
  if (!state) {
    state = { history: new EditHistory(), last: snapshotOf(field) };
    states.set(field, state);
  } else if (state.last.value !== field.value) {
    state.history.record(state.last, 'other', Date.now(), true);
    state.last = snapshotOf(field);
  }
  return state;
}

/** Writes `text` the way typing does, so that the component of the field hears about it. */
function writeText(field: TextField, text: string, inputType: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(prototype.prototype, 'value')?.set?.call(field, text);
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
}

function restore(field: TextField, command: 'undo' | 'redo'): void {
  const state = syncFieldHistory(field);
  const target = state.history[command](snapshotOf(field));
  if (!target) {
    return;
  }
  if (target.value !== field.value) {
    state.last = target;
    restoring = field;
    writeText(field, target.value, command === 'undo' ? 'historyUndo' : 'historyRedo');
    restoring = null;
  }
  field.setSelectionRange(target.selectionStart, target.selectionEnd);
  state.last = snapshotOf(field);
}

/** Starts undo and redo for the text fields of `page`; returns how to stop. */
export function followFieldEdits(page: Document): () => void {
  const start = (event: Event) => {
    const field = textFieldOf(event);
    if (field) {
      syncFieldHistory(field);
    }
  };
  const beforeInput = (event: InputEvent) => {
    const field = textFieldOf(event);
    if (!field) {
      return;
    }
    // From the Edit menu of the system.
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      restore(field, event.inputType === 'historyUndo' ? 'undo' : 'redo');
      return;
    }
    syncFieldHistory(field).last = snapshotOf(field);
  };
  // Before React hears about it, which may correct what was typed.
  const input = (event: Event) => {
    const field = textFieldOf(event);
    const state = field && states.get(field);
    if (!state || field === restoring) {
      return;
    }
    const { inputType = '', data = null } = event as Partial<InputEvent>;
    const { kind, breakGroup } = classifyInputType(inputType, data);
    state.history.record(state.last, kind, Date.now(), breakGroup);
    state.last = snapshotOf(field);
  };
  // What a component made of the typed text belongs to the same step.
  const afterInput = (event: Event) => {
    const field = textFieldOf(event);
    const state = field && states.get(field);
    if (state && field !== restoring) {
      state.last = snapshotOf(field);
    }
  };
  const keyDown = (event: KeyboardEvent) => {
    const field = event.defaultPrevented || event.isComposing ? null : textFieldOf(event);
    const command = field && getHistoryShortcut(event);
    if (command) {
      event.preventDefault();
      restore(field, command);
    }
  };

  page.addEventListener('focusin', start);
  page.addEventListener('beforeinput', beforeInput, true);
  page.addEventListener('input', input, true);
  page.addEventListener('input', afterInput);
  page.addEventListener('keydown', keyDown);
  return () => {
    page.removeEventListener('focusin', start);
    page.removeEventListener('beforeinput', beforeInput, true);
    page.removeEventListener('input', input, true);
    page.removeEventListener('input', afterInput);
    page.removeEventListener('keydown', keyDown);
  };
}
