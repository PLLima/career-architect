import type { KeyboardEvent } from 'react';

/** Where a key moves in a list of `count` tabs, or null for any other key. */
function nextTab(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * `onKeyDown` of a `role="tablist"`: the arrow keys, Home and End open and
 * focus another tab. Give the open tab `tabIndex` 0 and the others -1, so Tab
 * goes past the list.
 */
export function handleTabListKeys(event: KeyboardEvent<HTMLElement>): void {
  // A tab that cannot be opened yet is skipped, so the keys never stop on it.
  const tabs = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not(:disabled)'),
  ];
  const current = tabs.findIndex((tab) => tab === event.target);
  const next = current < 0 ? null : nextTab(event.key, current, tabs.length);
  if (next !== null) {
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  }
}
