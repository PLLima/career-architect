/**
 * The app's chat-style text boxes (Career Intake notes, the Studio's job context,
 * clarification answers), which `Ctrl+Enter` / `Cmd+Enter` sends.
 *
 * The app also writes into them (a dropped link is appended, a STAR template is inserted,
 * notes are cleared after a commit). `fieldHistory.ts` gives every text field undo and redo;
 * here each change made by the app becomes a step of its own.
 */
import {
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
} from 'react';
import { type TextField, syncFieldHistory } from '../utils/fieldHistory';
import { isApplePlatform } from '../utils/platform';

export interface TextHistoryOptions {
  value: string;
  onChange: (value: string) => void;
  /** Called on Ctrl/Cmd+Enter, e.g. to send the message. */
  onSubmit?: () => void;
}

export interface TextHistoryBindings<T extends TextField> {
  ref: RefObject<T | null>;
  value: string;
  onChange: (event: ChangeEvent<T>) => void;
  onKeyDown: (event: KeyboardEvent<T>) => void;
  'aria-keyshortcuts'?: string;
}

/** Whether Ctrl/Cmd+Enter was pressed (the shortcut that sends a message). */
function isSubmitShortcut(event: {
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

/** Props to spread on a controlled `<textarea>` or `<input>`. */
export function useTextHistory<T extends TextField>({
  value,
  onChange,
  onSubmit,
}: TextHistoryOptions): TextHistoryBindings<T> {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    if (ref.current) {
      syncFieldHistory(ref.current);
    }
  }, [value]);

  return {
    ref,
    value,
    onChange: (event) => onChange(event.currentTarget.value),
    onKeyDown: (event) => {
      if (onSubmit && !event.nativeEvent.isComposing && isSubmitShortcut(event)) {
        event.preventDefault();
        onSubmit();
      }
    },
    ...(onSubmit ? { 'aria-keyshortcuts': 'Control+Enter Meta+Enter' } : {}),
  };
}
