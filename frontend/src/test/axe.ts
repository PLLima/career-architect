import axe from 'axe-core';

/**
 * Accessibility problems in `container`, one readable line each. Checks WCAG
 * 2.1 A and AA plus axe's best practices; contrast needs a real browser and is
 * covered by the theme's own test.
 */
export async function accessibilityProblems(
  container: Element = document.body,
  /** Best-practice rules that do not apply here, each with a reason at the call. */
  skip: readonly string[] = [],
): Promise<string[]> {
  const { violations } = await axe.run(container, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
    rules: Object.fromEntries(
      ['color-contrast', ...skip].map((rule) => [rule, { enabled: false }]),
    ),
  });
  return violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${violation.help} — ${node.html.slice(0, 160)}`),
  );
}
