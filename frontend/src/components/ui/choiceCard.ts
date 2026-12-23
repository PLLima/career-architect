/** The row of a radio button or a checkbox with its text, in a list of choices. */
export const choiceCardClass = (checked: boolean, disabled = false): string =>
  `flex gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
    checked
      ? 'border-accent bg-accent/10 text-text-primary'
      : 'border-border-subtle text-text-secondary hover:border-accent/50'
  } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`;
