import axe from 'axe-core';

/**
 * Accessibility problems in `container`, one readable line each. Checks WCAG
 * 2.1 A and AA plus axe's best practices; contrast needs a real browser and is
 * covered by the theme's own test.
 */
export async function accessibilityProblems(container: Element = document.body): Promise<string[]> {
  const { violations } = await axe.run(container, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
    rules: { 'color-contrast': { enabled: false } },
  });
  return violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${violation.help} — ${node.html.slice(0, 160)}`),
  );
}
