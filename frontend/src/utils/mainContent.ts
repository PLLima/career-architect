/** The visible view's main area; views kept open in the background are `hidden`. */
function currentMain(): HTMLElement | null {
  return (
    [...document.querySelectorAll('main')].find((main) => !main.closest('[hidden]')) ?? null
  );
}

/** Moves the keyboard to the start of the visible view. */
export function focusMainContent(): void {
  const main = currentMain();
  if (main) {
    main.tabIndex = -1;
    main.focus();
  }
}

/** Moves the keyboard to the visible view's search box; false when it has none. */
export function focusSearch(): boolean {
  const search = currentMain()?.querySelector<HTMLInputElement>('input[type="search"]');
  search?.focus();
  search?.select();
  return Boolean(search);
}
