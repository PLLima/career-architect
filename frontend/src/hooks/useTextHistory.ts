/**
 * Undo/redo and "send" shortcuts for the app's chat-style text boxes (Career
 * Intake notes, the Studio's job context, clarification answers).
 *
 * The boxes are React-controlled and also change programmatically (a dropped
 * link is appended, a STAR template is inserted, notes are cleared after a
 * commit), which the browser's native undo stack does not follow. This keeps
 * an {@link EditHistory} instead: typing bursts collapse into one step, every
 * programmatic change is a step of its own, and the caret is restored.
 *
 * - `Ctrl+Z` / `Cmd+Z`: undo
 * - `Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y`: redo
 * - `Ctrl+Enter` / `Cmd+Enter`: `onSubmit` (when given)
 */
import {
  type ChangeEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  EditHistory,
  type EditSnapshot,
  classifyInputType,
  getHistoryShortcut,
} from '../utils/editHistory';
import { isApplePlatform } from '../utils/platform';

type TextControl = HTMLTextAreaElement | HTMLInputElement;

export interface TextHistoryOptions {
  value: string;
  onChange: (value: string) => void;
  /** Called on Ctrl/Cmd+Enter, e.g. to send the message. */
  onSubmit?: () => void;
}

export interface TextHistoryBindings<T extends TextControl> {
  value: string;
  onChange: (event: ChangeEvent<T>) => void;
  onKeyDown: (event: KeyboardEvent<T>) => void;
  onSelect: (event: SyntheticEvent<T>) => void;
  'aria-keyshortcuts'?: string;
}

/** Whether Ctrl/Cmd+Enter was pressed (the shortcut that sends a message). */
export function isSubmitShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
}

/** "⌘+Enter" on Apple platforms, "Ctrl+Enter" elsewhere, for button tooltips. */
export function submitShortcutLabel(platform?: string): string {
  return isApplePlatform(platform) ? '⌘+Enter' : 'Ctrl+Enter';
}

function snapshotOf(element: TextControl): EditSnapshot {
  const end = element.value.length;
  return {
    value: element.value,
    selectionStart: element.selectionStart ?? end,
    selectionEnd: element.selectionEnd ?? end,
  };
}

const atEnd = (value: string): EditSnapshot => ({
  value,
  selectionStart: value.length,
  selectionEnd: value.length,
});

/** Props to spread on a controlled `<textarea>` or `<input>`. */
export function useTextHistory<T extends TextControl = TextControl>({
  value,
  onChange,
  onSubmit,
}: TextHistoryOptions): TextHistoryBindings<T> {
  const [history] = useState(() => new EditHistory());
  // The box as it was before the next edit: value plus the caret/selection.
  const lastRef = useRef<EditSnapshot>(atEnd(value));
  // Caret to restore once an undo/redo value has rendered.
  const pendingSelectionRef = useRef<{ element: T; snapshot: EditSnapshot } | null>(null);

  useLayoutEffect(() => {
    if (value !== lastRef.current.value) {
      // Changed by the app, not by typing: make it a step of its own.
      history.record(lastRef.current, 'other', Date.now(), true);
      lastRef.current = atEnd(value);
    }
    const pending = pendingSelectionRef.current;
    pendingSelectionRef.current = null;
    pending?.element.setSelectionRange(
      pending.snapshot.selectionStart,
      pending.snapshot.selectionEnd,
    );
  }, [history, value]);

  const handleChange = (event: ChangeEvent<T>) => {
    const native = event.nativeEvent as Partial<InputEvent>;
    const { kind, breakGroup } = classifyInputType(native.inputType ?? '', native.data ?? null);
    history.record(lastRef.current, kind, Date.now(), breakGroup);
    lastRef.current = snapshotOf(event.currentTarget);
    onChange(event.currentTarget.value);
  };

  const handleSelect = (event: SyntheticEvent<T>) => {
    if (event.currentTarget.value === lastRef.current.value) {
      lastRef.current = snapshotOf(event.currentTarget);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<T>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (isSubmitShortcut(event)) {
      if (onSubmit) {
        event.preventDefault();
        onSubmit();
      }
      return;
    }
    const command = getHistoryShortcut(event);
    if (!command) {
      return;
    }
    event.preventDefault();
    const current = snapshotOf(event.currentTarget);
    const target = command === 'undo' ? history.undo(current) : history.redo(current);
    if (!target) {
      return;
    }
    lastRef.current = target;
    if (target.value === current.value) {
      event.currentTarget.setSelectionRange(target.selectionStart, target.selectionEnd);
      return;
    }
    pendingSelectionRef.current = { element: event.currentTarget, snapshot: target };
    onChange(target.value);
  };

  return {
    value,
    onChange: handleChange,
    onKeyDown: handleKeyDown,
    onSelect: handleSelect,
    ...(onSubmit ? { 'aria-keyshortcuts': 'Control+Enter Meta+Enter' } : {}),
  };
}
