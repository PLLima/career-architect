import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { handleTabListKeys } from '../../utils/tabListKeys';

export interface SegmentedTab<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** A count shown after the label, e.g. the number of documents. */
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  /** Spoken name of the tab list. */
  label: string;
  /** Shared by the tabs and their `TabPanel`, e.g. from `useId()`. */
  idBase: string;
  tabs: readonly SegmentedTab<T>[];
  value: T;
  onChange: (value: T) => void;
}

const tabId = (idBase: string, value: string) => `${idBase}-tab-${value}`;
const panelId = (idBase: string) => `${idBase}-panel`;

/**
 * A row of tabs that switches between views of one panel: arrow keys, Home
 * and End move between tabs, and Tab goes on to the open panel.
 */
export function SegmentedTabs<T extends string>({
  label,
  idBase,
  tabs,
  value,
  onChange,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={handleTabListKeys}
      className="inline-flex flex-wrap rounded-xl border border-border-subtle bg-surface-panel p-1"
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        const Icon = tab.icon;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={tabId(idBase, tab.value)}
            aria-selected={selected}
            aria-controls={panelId(idBase)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.value)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              selected
                ? 'bg-accent text-white shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {Icon && <Icon aria-hidden="true" className="h-3.5 w-3.5" />}
            {tab.label}
            {tab.count !== undefined && (
              <span
                className={`rounded-full px-1.5 font-mono text-[10px] ${
                  selected ? 'bg-white/20 text-white' : 'bg-surface-elevated text-text-muted'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface TabPanelProps {
  idBase: string;
  /** The open tab. */
  value: string;
  className?: string;
  children: ReactNode;
}

/** The panel the open tab of a `SegmentedTabs` shows. */
export function TabPanel({ idBase, value, className, children }: TabPanelProps) {
  return (
    <div
      role="tabpanel"
      id={panelId(idBase)}
      aria-labelledby={tabId(idBase, value)}
      className={className}
    >
      {children}
    </div>
  );
}
