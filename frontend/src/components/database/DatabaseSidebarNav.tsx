import type { ProfileSectionCounts } from '../../api/profileTypes';
import { DATABASE_NAV_ICONS } from './databaseNavIcons';
import { type DatabaseNavKey, databaseNavLabel, PROFILE_SECTIONS } from './sectionMeta';

interface DatabaseSidebarNavProps {
  activeNav: DatabaseNavKey;
  counts: ProfileSectionCounts | null;
  onSelect: (key: DatabaseNavKey) => void;
}

function GroupHeading({ children }: { children: string }) {
  return (
    <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
      {children}
    </div>
  );
}

/** The Career Database's sidebar: profile, sections (with counts), history and external profiles. */
export function DatabaseSidebarNav({ activeNav, counts, onSelect }: DatabaseSidebarNavProps) {
  const navButton = (key: DatabaseNavKey, count?: number) => {
    const active = activeNav === key;
    // The career sections have no icon and tighter rows, as their list is long.
    const Icon = key in DATABASE_NAV_ICONS
      ? DATABASE_NAV_ICONS[key as keyof typeof DATABASE_NAV_ICONS]
      : null;
    return (
      <button
        key={key}
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={() => onSelect(key)}
        className={`flex w-full items-center justify-between rounded-lg px-2.5 ${
          Icon ? 'py-2' : 'py-1.5'
        } text-left text-xs font-medium transition ${
          active
            ? 'bg-accent text-white'
            : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">{databaseNavLabel(key)}</span>
        </span>
        {count !== undefined && (
          <span
            className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
              active ? 'bg-white/20 text-white' : 'bg-surface-elevated text-text-muted'
            }`}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Database sections">
      {navButton('core')}
      {navButton('media')}

      <GroupHeading>Career Sections</GroupHeading>
      {PROFILE_SECTIONS.map(({ key }) => navButton(key, counts?.[key] ?? 0))}

      <GroupHeading>Generated History</GroupHeading>
      {navButton('documents', (counts?.resumes ?? 0) + (counts?.coverLetters ?? 0))}

      <GroupHeading>External Profiles</GroupHeading>
      {navButton('github')}
      {navButton('linkedin')}
    </nav>
  );
}
