import { useEffect, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => !element.closest('[hidden], [inert]'),
  );
}

/**
 * Keyboard focus for a modal dialog: focus moves into `ref` when it opens
 * (unless something inside already has it), Tab cycles within it, and focus
 * returns to where it was when it closes.
 */
export function useModalFocus(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const dialog = ref.current;
    if (!enabled || !dialog) {
      return undefined;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.contains(opener)) {
      if (!dialog.hasAttribute('tabindex')) {
        dialog.tabIndex = -1;
      }
      (focusableElements(dialog)[0] ?? dialog).focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') {
        return;
      }
      const elements = focusableElements(dialog);
      const active = document.activeElement;
      const first = elements[0];
      const last = elements.at(-1);
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (opener?.isConnected && !dialog.contains(opener)) {
        opener.focus();
      }
    };
  }, [ref, enabled]);
}
