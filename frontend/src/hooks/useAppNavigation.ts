import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_VIEWS, type AppView } from '../appViews';
import { focusMainContent, focusSearch } from '../utils/mainContent';
import { isApplePlatform } from '../utils/platform';
import { loadStoredRecord, saveStoredRecord } from '../utils/storedRecord';
import { isDialogOpen } from './useDialog';

const STORAGE_KEY = 'career-architect:shortcuts:v1';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

/** Elements that use the keys someone types. */
const TYPING = 'input, textarea, select, [contenteditable="true"], [role="combobox"]';

/** The view an Alt+digit key opens, if it is one. */
function viewForKey(event: KeyboardEvent, typing: boolean): AppView | null {
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
  const onlyAlt =
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.getModifierState('AltGraph');
  // On a Mac, Option+digit types a character in text fields.
  if (!digit || !onlyAlt || (typing && isApplePlatform())) {
    return null;
  }
  return APP_VIEWS[Number(digit) - 1]?.id ?? null;
}

/**
 * Keyboard side of switching views: Alt+1 to Alt+5 open them, "/" goes to the
 * search box and "?" lists the shortcuts. The two single keys can be turned
 * off (WCAG 2.1.4), as speech input can trigger them by accident. The page
 * title follows the view, and the keyboard continues in the new view when the
 * control that had it is gone.
 */
export function useAppNavigation(activeView: AppView, onViewChange: (view: AppView) => void) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [singleKeys, setSingleKeys] = useState(
    () => loadStoredRecord(STORAGE_KEY, isBoolean).singleKeys ?? true,
  );
  const previousView = useRef(activeView);
  const openedByKey = useRef(false);

  useEffect(() => {
    const label = APP_VIEWS.find((view) => view.id === activeView)?.label;
    document.title = `${label} · Career Architect`;
    if (previousView.current !== activeView) {
      previousView.current = activeView;
      if (openedByKey.current || document.activeElement === document.body) {
        focusMainContent();
      }
    }
    openedByKey.current = false;
  }, [activeView]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isDialogOpen()) {
        return;
      }
      const typing = event.target instanceof Element && event.target.closest(TYPING) !== null;
      const view = viewForKey(event, typing);
      if (view) {
        event.preventDefault();
        if (view === activeView) {
          focusMainContent();
        } else {
          openedByKey.current = true;
          onViewChange(view);
        }
        return;
      }
      if (!singleKeys || typing || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (event.key === '/' && focusSearch()) {
        event.preventDefault();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeView, onViewChange, singleKeys]);

  const changeSingleKeys = useCallback((enabled: boolean) => {
    setSingleKeys(enabled);
    saveStoredRecord(STORAGE_KEY, { singleKeys: enabled });
  }, []);

  return {
    shortcutsOpen,
    openShortcuts: useCallback(() => setShortcutsOpen(true), []),
    closeShortcuts: useCallback(() => setShortcutsOpen(false), []),
    singleKeys,
    changeSingleKeys,
  };
}
