const BASE =
  'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45';

/** The action a dialog is for. */
export const primaryButtonClass = `${BASE} bg-accent font-semibold text-white shadow-sm enabled:hover:bg-accent-hover`;
/** Another way forward. */
export const secondaryButtonClass = `${BASE} border border-border-subtle bg-surface-panel font-medium text-text-secondary enabled:hover:border-accent/50 enabled:hover:text-text-primary`;
/** Leaving without doing anything. */
export const quietButtonClass = `${BASE} font-medium text-text-muted enabled:hover:text-text-primary`;
/** A small action that only an icon stands for: its name is said and shown on pointing at it. */
export const iconButtonClass =
  'inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface-panel text-text-muted transition-colors enabled:hover:border-accent/50 enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45';
/** Next to one of the others, for what deletes something. */
export const deleteHoverClass = 'enabled:hover:border-red-500/40! enabled:hover:text-danger!';
/** What a row of a list can do, next to it. */
export const smallButtonClass =
  'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle px-2 text-xs text-text-muted transition enabled:hover:border-accent/50 enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45';
