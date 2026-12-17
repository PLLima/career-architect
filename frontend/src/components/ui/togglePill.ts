/** Classes of a rounded on/off pill (target sections, filters, export options). */
export const togglePillClass = (active: boolean): string =>
  `cursor-pointer select-none rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
    active
      ? 'border-accent bg-accent/15 text-accent'
      : 'border-border-subtle bg-surface-elevated text-text-secondary hover:border-accent/50 hover:text-text-primary'
  }`;
