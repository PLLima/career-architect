import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  FOCUS_AREA_ICONS,
  normalizeLucideIconKey,
  resolveLucideIcon,
} from './lucideIconRegistry';

interface FocusAreaIconDisplayProps {
  name: string | null | undefined;
  className?: string;
}

export function FocusAreaIconDisplay({
  name,
  className = 'h-4 w-4',
}: FocusAreaIconDisplayProps) {
  const Icon = resolveLucideIcon(name);
  return <Icon className={className} aria-hidden="true" />;
}

interface LucideIconPickerProps {
  value: string;
  onChange: (nextIconName: string) => void;
}

export function LucideIconPicker({ value, onChange }: LucideIconPickerProps) {
  const [query, setQuery] = useState('');
  const normalizedSelected = normalizeLucideIconKey(value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return FOCUS_AREA_ICONS;
    }
    return FOCUS_AREA_ICONS.filter(
      (opt) =>
        opt.name.includes(q) ||
        opt.label.toLowerCase().includes(q) ||
        opt.keywords.includes(q),
    );
  }, [query]);

  return (
    <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-base p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <FocusAreaIconDisplay name={value} className="h-4 w-4" />
          </span>
          <div>
            <span className="block text-xs font-medium text-text-secondary">
              Lucide Icon
            </span>
            <span className="cursor-text select-text font-mono text-[10px] text-text-muted">
              {normalizedSelected}
            </span>
          </div>
        </div>
        <div className="relative w-48">
          <Search className="pointer-events-none absolute top-1.5 left-2 h-3.5 w-3.5 text-text-muted" />
          <input
            type="search"
            aria-label="Search Lucide icons"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search icons (brain, cpu...)"
            className="w-full rounded-md border border-border-subtle bg-surface-panel py-1 pr-2 pl-7 text-[11px] text-text-primary outline-none focus:border-accent"
          />
        </div>
      </div>

      <div
        role="listbox"
        aria-label="Lucide icon gallery"
        className="grid max-h-40 grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1.5 overflow-y-auto pt-1"
      >
        {filtered.length === 0 ? (
          <p className="col-span-full py-3 text-center text-[11px] text-text-muted">
            No matching Lucide icons found.
          </p>
        ) : (
          filtered.map((opt) => {
            const Icon = opt.icon;
            const active = opt.name === normalizedSelected;
            return (
              <button
                key={opt.name}
                type="button"
                role="option"
                aria-selected={active}
                title={`${opt.label} (${opt.name})`}
                aria-label={opt.name}
                onClick={() => onChange(opt.name)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border p-2 transition ${
                  active
                    ? 'border-accent bg-accent text-white shadow-xs'
                    : 'border-border-subtle bg-surface-panel text-text-secondary hover:border-accent/60 hover:text-text-primary'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="max-w-full truncate font-mono text-[9px]">
                  {opt.name}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
