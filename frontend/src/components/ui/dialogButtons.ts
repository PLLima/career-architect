const BASE =
  'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45';

/** The action a dialog is for. */
export const primaryButtonClass = `${BASE} bg-accent font-semibold text-white shadow-sm enabled:hover:bg-accent-hover`;
/** Another way forward. */
export const secondaryButtonClass = `${BASE} border border-border-subtle bg-surface-panel font-medium text-text-secondary enabled:hover:border-accent/50 enabled:hover:text-text-primary`;
/** Leaving without doing anything. */
export const quietButtonClass = `${BASE} font-medium text-text-muted enabled:hover:text-text-primary`;
