import { ArrowRight, ChevronDown, Database, Rocket } from 'lucide-react';
import { useId, useRef } from 'react';
import type { ProfileSectionCounts } from '../../api/profileTypes';
import { DatabaseSidebarNav } from './DatabaseSidebarNav';
import { type DatabaseNavKey, databaseNavLabel } from './sectionMeta';

interface DatabaseSidebarProps {
  ownerName: string | undefined;
  activeNav: DatabaseNavKey;
  counts: ProfileSectionCounts | null;
  onSelect: (key: DatabaseNavKey) => void;
  /** In a narrow window the sections fold behind a button, and take the whole view when open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Rebuilds the portfolio website; left out when that is not set up. */
  onDeploy?: () => void;
  deploying: boolean;
  onOpenStudio: () => void;
}

/** The Career Database's sidebar, or its folded menu in a narrow window. */
export function DatabaseSidebar({
  ownerName,
  activeNav,
  counts,
  onSelect,
  open,
  onOpenChange,
  onDeploy,
  deploying,
  onOpenStudio,
}: DatabaseSidebarProps) {
  const sectionsId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);

  const select = (key: DatabaseNavKey) => {
    onSelect(key);
    if (open) {
      // The pressed entry folds away, so focus goes back to the button that opened it.
      onOpenChange(false);
      toggleRef.current?.focus();
    }
  };

  return (
    <aside
      aria-label="Career Database sidebar"
      className={`flex min-h-0 flex-col border-border-subtle bg-surface-panel max-md:border-b md:w-60 md:shrink-0 md:border-r ${
        open ? 'max-md:flex-1' : 'max-md:shrink-0'
      }`}
    >
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 md:border-b md:border-border-subtle md:py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
            <Database className="h-4 w-4 shrink-0 text-accent" />
            <span data-testid="career-database-title" className="cursor-text select-text">
              Career Database
            </span>
          </div>
          <p className="mt-0.5 cursor-text select-text truncate text-[11px] text-text-muted">
            {ownerName ?? 'Career portfolio'}
          </p>
        </div>
        <button
          ref={toggleRef}
          type="button"
          aria-expanded={open}
          aria-controls={sectionsId}
          onClick={() => onOpenChange(!open)}
          className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:border-accent md:hidden"
        >
          <span className="sr-only">Sections, now showing</span>
          <span className="truncate">{databaseNavLabel(activeNav)}</span>
          <ChevronDown
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      <div
        id={sectionsId}
        className={`min-h-0 flex-1 flex-col ${open ? 'flex' : 'hidden md:flex'}`}
      >
        <DatabaseSidebarNav activeNav={activeNav} counts={counts} onSelect={select} />

        <div className="space-y-1.5 border-t border-border-subtle p-2.5">
          {onDeploy && (
            <button
              type="button"
              disabled={deploying}
              onClick={onDeploy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-[11px] font-semibold text-text-primary transition hover:border-accent hover:text-accent disabled:opacity-50"
            >
              <Rocket className="h-3.5 w-3.5" />
              {deploying ? 'Deploying...' : 'Deploy pllima.com'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenStudio}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent/10 px-2.5 py-1.5 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-white"
          >
            <span>Open Document Studio</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
