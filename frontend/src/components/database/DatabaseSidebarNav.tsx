import {
  Archive,
  BriefcaseBusiness,
  FolderGit2,
  Image as ImageIcon,
  type LucideIcon,
  User,
} from 'lucide-react';
import type { ProfileSectionCounts } from '../../api/profileTypes';
import { type DatabaseNavKey, databaseNavLabel, PROFILE_SECTIONS } from './sectionMeta';

interface NavButtonProps {
  label: string;
  icon?: LucideIcon;
  active: boolean;
  count?: number;
  /** Tighter rows for the long list of career sections. */
  compact?: boolean;
  onClick: () => void;
}

function NavButton({ label, icon: Icon, active, count, compact = false, onClick }: NavButtonProps) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-lg px-2.5 ${
        compact ? 'py-1.5' : 'py-2'
      } text-left text-xs font-medium transition ${
        active
          ? 'bg-accent text-white'
          : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
      }`}
    >
      <span className="inline-flex min-w-0 items-center gap-2">
        {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
        <span className="truncate">{label}</span>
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
}

function GroupHeading({ children }: { children: string }) {
  return (
    <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
      {children}
    </div>
  );
}

const EXTERNAL_PROFILES: ReadonlyArray<{ key: DatabaseNavKey; icon: LucideIcon }> = [
  { key: 'github', icon: FolderGit2 },
  { key: 'linkedin', icon: BriefcaseBusiness },
];

interface DatabaseSidebarNavProps {
  activeNav: DatabaseNavKey;
  counts: ProfileSectionCounts | null;
  onSelect: (key: DatabaseNavKey) => void;
}

/** The Career Database's sidebar: profile, sections (with counts), history and external profiles. */
export function DatabaseSidebarNav({ activeNav, counts, onSelect }: DatabaseSidebarNavProps) {
  const totalDocsCount = (counts?.resumes ?? 0) + (counts?.coverLetters ?? 0);
  return (
    <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Database sections">
      <NavButton
        label={databaseNavLabel('core')}
        icon={User}
        active={activeNav === 'core'}
        onClick={() => onSelect('core')}
      />
      <NavButton
        label={databaseNavLabel('media')}
        icon={ImageIcon}
        active={activeNav === 'media'}
        onClick={() => onSelect('media')}
      />

      <GroupHeading>Career Sections</GroupHeading>
      {PROFILE_SECTIONS.map((sec) => (
        <NavButton
          key={sec.key}
          label={sec.label}
          active={activeNav === sec.key}
          count={counts?.[sec.key] ?? 0}
          compact
          onClick={() => onSelect(sec.key)}
        />
      ))}

      <GroupHeading>Generated History</GroupHeading>
      <NavButton
        label={databaseNavLabel('documents')}
        icon={Archive}
        active={activeNav === 'documents'}
        count={totalDocsCount}
        onClick={() => onSelect('documents')}
      />

      <GroupHeading>External Profiles</GroupHeading>
      {EXTERNAL_PROFILES.map(({ key, icon }) => (
        <NavButton
          key={key}
          label={databaseNavLabel(key)}
          icon={icon}
          active={activeNav === key}
          onClick={() => onSelect(key)}
        />
      ))}
    </nav>
  );
}
