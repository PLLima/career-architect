const REGION_ID = 'announcements';

/** Props of the page's one hidden area whose changes screen readers read out. */
export const announcementRegion = { id: REGION_ID, role: 'status', className: 'sr-only' } as const;

/** Has screen readers read `message` when only a button's look shows a result. */
export function announce(message: string): void {
  const region = document.getElementById(REGION_ID);
  if (region) {
    // Emptied first: repeating the same text is a change again.
    region.textContent = '';
    setTimeout(() => {
      region.textContent = message;
    }, 50);
  }
}
