import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]';
const FIELD =
  'input:not([type="checkbox"], [type="radio"]), select, textarea, [role="textbox"], [role="combobox"]';
/** Where a long form begins, when a text field further on would hide its start. */
const START = '[data-starts-here]';

/** The open dialogs, the topmost last. Only that one reacts to the keyboard. */
const openDialogs: HTMLElement[] = [];

/** Whether a dialog is open, so that app-wide shortcuts leave its keys alone. */
export function isDialogOpen(): boolean {
  // One that is gone from the page stays listed until its effect is cleaned up.
  return openDialogs.some((dialog) => dialog.isConnected);
}

/** Tab stops on one radio button per group: the chosen one, if there is one. */
function isSkippedRadio(element: HTMLElement, container: HTMLElement): boolean {
  return (
    element instanceof HTMLInputElement &&
    element.type === 'radio' &&
    !element.checked &&
    [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')].some(
      (radio) => radio.name === element.name && radio.checked,
    )
  );
}

/** What Tab stops on inside `container`, in order. */
function focusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) =>
      element.getAttribute('tabindex') !== '-1' &&
      !element.closest('[hidden], [inert]') &&
      (element.checkVisibility?.() ?? true) &&
      !isSkippedRadio(element, container),
  );
}

/** Keeps Tab inside `dialog`, going around at both ends. */
function cycleFocus(event: KeyboardEvent, dialog: HTMLElement): void {
  const elements = focusableElements(dialog);
  const active = document.activeElement;
  const inside = active !== dialog && dialog.contains(active);
  const edge = event.shiftKey ? elements[0] : elements.at(-1);
  if (inside && active !== edge) {
    return;
  }
  event.preventDefault();
  (elements.at(event.shiftKey ? -1 : 0) ?? dialog).focus();
}

/**
 * Keyboard behavior of a modal dialog; put the returned ref on the element
 * with the dialog role. Focus moves to its first text field (or first control, or
 * to what is marked with `data-starts-here`) when it opens, Tab stays inside, Escape calls `onClose` unless `canClose` is
 * false, and focus returns to where it was when it closes. With dialogs on top
 * of each other, only the topmost reacts; an open dropdown list gets Escape
 * first.
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(
  onClose: () => void,
  canClose = true,
): RefObject<T | null> {
  const dialogRef = useRef<T>(null);
  const latest = useRef({ onClose, canClose });
  useEffect(() => {
    latest.current = { onClose, canClose };
  }, [onClose, canClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return undefined;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openDialogs.push(dialog);
    if (!dialog.hasAttribute('tabindex')) {
      dialog.tabIndex = -1;
    }
    if (!dialog.contains(opener)) {
      const elements = focusableElements(dialog);
      const first =
        elements.find((element) => element.matches(START)) ??
        elements.find((element) => element.matches(FIELD));
      (first ?? elements[0] ?? dialog).focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openDialogs.at(-1) !== dialog) {
        return;
      }
      if (event.key === 'Tab') {
        cycleFocus(event, dialog);
        return;
      }
      const inOpenList =
        event.target instanceof Element &&
        event.target.closest('[role="combobox"][aria-expanded="true"], [data-open-list]') !== null;
      if (event.key === 'Escape' && !inOpenList) {
        // Captured and stopped, so nothing beneath the dialog closes as well.
        event.stopImmediatePropagation();
        if (latest.current.canClose) {
          latest.current.onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      openDialogs.splice(openDialogs.indexOf(dialog), 1);
      if (opener?.isConnected && !dialog.contains(opener)) {
        opener.focus();
      }
    };
  }, []);

  return dialogRef;
}
