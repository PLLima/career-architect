import type { LucideIcon } from 'lucide-react';

export interface LayoutOption<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
}

interface LayoutToggleProps<T extends string> {
  /** Spoken name of the group. */
  label: string;
  options: readonly LayoutOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** Joined buttons that change how the same content is shown, e.g. as a list or as cards. */
export function LayoutToggle<T extends string>({
  label,
  options,
  value,
  onChange,
}: LayoutToggleProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
            option.value === value
              ? 'bg-accent text-white shadow-xs'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <option.icon aria-hidden="true" className="h-3.5 w-3.5" />
          {option.label}
        </button>
      ))}
    </div>
  );
}
