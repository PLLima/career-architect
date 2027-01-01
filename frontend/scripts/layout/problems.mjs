/**
 * Runs inside the page: what does not fit in the window as it is now. Text that
 * ends in "…" is fine (it is cut on purpose), and so is a code block or a page
 * that somebody zoomed in on, scrolling sideways in its own box.
 */
export function findLayoutProblems() {
  const problems = new Set();
  const controls = 'button,a[href],input,select,textarea,[role=combobox],[role=tab],[role=textbox]';
  const ignored =
    '.sr-only,[hidden],[aria-hidden=true],.cm-editor,.textLayer,details:not([open]) > :not(summary)';
  const windowWidth = window.innerWidth;
  const windowHeight = window.innerHeight;

  const describe = (element) => {
    const text =
      element.getAttribute('aria-label') ||
      element.textContent ||
      element.getAttribute('placeholder') ||
      '';
    return `${element.tagName.toLowerCase()} "${text.replace(/\s+/g, ' ').trim().slice(0, 50)}"`;
  };
  const isShown = (element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && !element.closest(ignored)
    );
  };
  const ancestors = (element) => {
    const list = [];
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      list.push(parent);
      if (getComputedStyle(parent).position === 'fixed') {
        break;
      }
    }
    return list;
  };
  const scrolls = (overflow) => overflow === 'auto' || overflow === 'scroll';

  const pageWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (pageWidth > windowWidth + 1) {
    problems.add(`the page is ${pageWidth - windowWidth}px wider than the window`);
  }
  const pageHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  if (pageHeight > windowHeight + 1) {
    problems.add(`the page is ${pageHeight - windowHeight}px taller than the window`);
  }

  const shown = [...document.body.querySelectorAll('*')].filter(isShown);
  for (const element of shown) {
    const style = getComputedStyle(element);
    if (
      scrolls(style.overflowX) &&
      element.scrollWidth > element.clientWidth + 2 &&
      !element.matches('pre, [data-zoomed]')
    ) {
      problems.add(`scrolls sideways: ${describe(element)}`);
    }

    const isControl = element.matches(controls);
    const hasText = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
    );
    if (!isControl && !hasText) {
      continue;
    }
    const box = element.getBoundingClientRect();
    let top = box.top;
    let bottom = box.bottom;
    let reachableX = false;
    let reachableY = false;
    for (const parent of ancestors(element)) {
      const parentStyle = getComputedStyle(parent);
      const parentBox = parent.getBoundingClientRect();
      reachableX ||= scrolls(parentStyle.overflowX);
      reachableY ||= scrolls(parentStyle.overflowY);
      const cutX =
        !reachableX &&
        parentStyle.overflowX !== 'visible' &&
        (box.right > parentBox.right + 2 || box.left < parentBox.left - 2);
      // A line-clamp box cuts extra lines off with "…" on purpose; check its visible lines above it.
      if (Number(parentStyle.webkitLineClamp) > 0 && parentStyle.overflowY !== 'visible') {
        top = Math.min(Math.max(top, parentBox.top), parentBox.bottom);
        bottom = Math.max(Math.min(bottom, parentBox.bottom), parentBox.top);
        if (cutX) {
          problems.add(`cut off: ${describe(element)}`);
          break;
        }
        continue;
      }
      const cutY =
        !reachableY &&
        parentStyle.overflowY !== 'visible' &&
        (bottom > parentBox.bottom + 3 || top < parentBox.top - 3);
      if (cutX || cutY) {
        problems.add(`cut off: ${describe(element)}`);
        break;
      }
    }
    if (!reachableX && (box.right > windowWidth + 1 || box.left < -1)) {
      problems.add(`outside the window: ${describe(element)}`);
    }
    if (!reachableY && (bottom > windowHeight + 1 || top < -1)) {
      problems.add(`outside the window: ${describe(element)}`);
    }
    if (hasText && box.width < 24 && element.textContent.trim().length > 6) {
      problems.add(`squeezed to ${Math.round(box.width)}px: ${describe(element)}`);
    }
  }

  for (const element of shown.filter((candidate) => candidate.matches(controls))) {
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const hiddenByScrolling = [document.documentElement, ...ancestors(element)].some((parent) => {
      const area =
        parent === document.documentElement
          ? { left: 0, top: 0, right: windowWidth, bottom: windowHeight }
          : parent.getBoundingClientRect();
      const clips = parent === document.documentElement || getComputedStyle(parent).overflow !== 'visible';
      return clips && (x < area.left || x > area.right || y < area.top || y > area.bottom);
    });
    if (hiddenByScrolling) {
      continue;
    }
    const onTop = document.elementFromPoint(x, y);
    const cover = onTop?.closest(controls);
    const dialog = onTop?.closest('[role=dialog],[role=alertdialog],[role=listbox]');
    if (
      cover &&
      !element.contains(onTop) &&
      !onTop.contains(element) &&
      (!dialog || dialog.contains(element))
    ) {
      problems.add(`${describe(element)} is covered by ${describe(cover)}`);
    }
  }

  // Above a list: one line of filters unless more were asked for, and the count below its start.
  for (const bar of document.querySelectorAll('[data-testid=browse-bar]')) {
    const [fields, last] = bar.children;
    const tops = new Set([...fields.children].map((field) => field.getBoundingClientRect().top));
    const isOpen = last.querySelector('[aria-expanded=true]') !== null;
    if (tops.size > 1 && !isOpen) {
      problems.add(`filters on ${tops.size} lines: ${describe(fields)}`);
    }
    const count = last.querySelector('[role=status]').getBoundingClientRect();
    if (Math.abs(count.left - fields.getBoundingClientRect().left) > 1) {
      problems.add(`the number of entries is not on the left: ${describe(last)}`);
    }
  }
  // In a dialog header, the close button shares the first line with the title.
  for (const close of document.querySelectorAll('[data-dialog-close]')) {
    const dialog = close.closest('[role=dialog],[role=alertdialog]');
    const titleId = dialog?.getAttribute('aria-labelledby');
    const title = titleId ? document.getElementById(titleId) : null;
    if (title && close.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 1) {
      problems.add(`close button wrapped below title: ${describe(title)}`);
    }
  }
  return [...problems];
}
