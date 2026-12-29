import {
  ArrowRight,
  ClipboardList,
  FileCode2,
  type LucideIcon,
  MessageSquarePlus,
  Newspaper,
} from 'lucide-react';
import { type ReactNode, useId } from 'react';
import type { ProfessionalProfile, ProfileSectionCounts } from '../api/profileTypes';
import { countOf } from '../utils/countOf';
import { DATABASE_NAV_ICONS } from './database/databaseNavIcons';
import { FormattedCareerText } from './database/RichTextEditor';
import {
  type DatabaseNavKey,
  databaseNavLabel,
  PROFILE_SECTIONS,
  pickLocalized,
} from './database/sectionMeta';

interface MainMenuHomeProps {
  profile: ProfessionalProfile | null;
  counts: ProfileSectionCounts | null;
  studioBusy: boolean;
  onOpenStudio: () => void;
  onOpenIntake: () => void;
  onOpenApplications: () => void;
  onOpenDigest: () => void;
  onOpenDatabase: (section: DatabaseNavKey) => void;
}

const CoreIcon = DATABASE_NAV_ICONS.core;

const CARD_CLASS =
  'group rounded-xl border border-border-subtle bg-surface-panel text-left transition hover:border-accent';

interface DestinationProps {
  icon: LucideIcon;
  title: string;
  description: string;
  /** The places where work starts are larger than the others. */
  primary?: boolean;
  badge?: string;
  onOpen: () => void;
}

/** A card that opens one place of the app and says what it is for. */
function Destination({
  icon: Icon,
  title,
  description,
  primary = false,
  badge,
  onOpen,
}: DestinationProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${CARD_CLASS} flex items-start gap-3 ${primary ? 'p-5' : 'p-3.5'}`}
    >
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent ${
          primary ? 'h-10 w-10' : 'h-8 w-8'
        }`}
      >
        <Icon className={primary ? 'h-5 w-5' : 'h-4 w-4'} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={`font-semibold text-text-primary ${primary ? 'text-base' : 'text-sm'}`}
          >
            {title}
          </span>
          {badge && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-warning">
              {badge}
            </span>
          )}
        </span>{' '}
        <span className="mt-1 block text-xs leading-relaxed text-text-muted">{description}</span>
      </span>
      {primary && (
        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-0.5" />
      )}
    </button>
  );
}

function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="space-y-2.5">
      <h3
        id={titleId}
        className="cursor-text select-text text-xs font-semibold uppercase tracking-wider text-text-muted"
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * The first view: where to start working, and one way into each part of the
 * Career Database, under the same names as in the navigation. The rows are always
 * full: 4 cards (1 or 2 per row), then 10 (2 or 5 per row), then 4 (1, 2 or 4 per row).
 */
export function MainMenuHome({
  profile,
  counts,
  studioBusy,
  onOpenStudio,
  onOpenIntake,
  onOpenApplications,
  onOpenDigest,
  onOpenDatabase,
}: MainMenuHomeProps) {
  const tagline = pickLocalized(profile?.i18n_strings?.tagline, 'en');
  const savedDocuments = counts
    ? `${countOf(counts.resumes, 'resume')} and ${countOf(counts.coverLetters, 'cover letter')}.`
    : 'Every resume and cover letter you generated.';
  const applications = counts?.applications
    ? `${countOf(counts.applications, 'application')}: where each one`
    : 'Where every application';
  const places: { key: keyof typeof DATABASE_NAV_ICONS; description: string }[] = [
    { key: 'documents', description: savedDocuments },
    { key: 'media', description: 'The photo and signature your documents use.' },
    { key: 'github', description: 'Your profile README and repository details.' },
    { key: 'linkedin', description: 'Profile texts and posts, ready to copy.' },
  ];

  return (
    <main
      data-testid="main-menu-home"
      className="flex-1 overflow-y-auto bg-surface-base px-4 py-6 sm:px-6 sm:py-8"
    >
      <div className="mx-auto max-w-5xl space-y-7">
        <header className="space-y-1.5">
          <h2 className="cursor-text select-text text-2xl font-bold tracking-tight wrap-anywhere text-text-primary">
            {profile?.name?.trim() || 'Career Architect'}
          </h2>
          <p className="cursor-text select-text max-w-2xl text-sm text-text-secondary">
            <FormattedCareerText
              text={tagline || 'Your career records, and the documents written from them.'}
            />
          </p>
        </header>

        <MenuGroup title="Start working">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Destination
              primary
              icon={FileCode2}
              title="Document Studio"
              description="Write targeted resumes, cover letters, networking handouts and CVs in English, French and Portuguese, then edit them and check the PDF."
              badge={studioBusy ? 'Generation running' : undefined}
              onOpen={onOpenStudio}
            />
            <Destination
              primary
              icon={MessageSquarePlus}
              title="Career Intake"
              description="Describe what is new in your own words, or add screenshots, files and GitHub repositories, and review the drafted entries before you save them."
              onOpen={onOpenIntake}
            />
            <Destination
              primary
              icon={ClipboardList}
              title="Applications"
              description={`${applications} stands, what happened since, and the documents, job posting, answers and notes that belong to it.`}
              onOpen={onOpenApplications}
            />
            <Destination
              primary
              icon={Newspaper}
              title="Job Digest"
              description="New jobs that fit you, read from the lists of employers and job sites at most twice a day, without AI and without sending anything about you."
              onOpen={onOpenDigest}
            />
          </div>
        </MenuGroup>

        <MenuGroup title="Career Database">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
            {(['core', ...PROFILE_SECTIONS.map((section) => section.key)] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onOpenDatabase(key)}
                className={`${CARD_CLASS} flex items-center justify-between gap-2 px-3.5 py-3`}
              >
                <span className="min-w-0 text-xs font-medium wrap-anywhere text-text-secondary group-hover:text-text-primary">
                  {databaseNavLabel(key)}
                </span>{' '}
                {key === 'core' ? (
                  <CoreIcon className="h-4 w-4 shrink-0 text-accent" />
                ) : (
                  <span className="font-mono text-base font-bold text-text-primary">
                    {counts ? counts[key] : <span aria-hidden="true">–</span>}
                  </span>
                )}
              </button>
            ))}
          </div>
        </MenuGroup>

        <MenuGroup title="Documents, media and profiles">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {places.map(({ key, description }) => (
              <Destination
                key={key}
                icon={DATABASE_NAV_ICONS[key]}
                title={databaseNavLabel(key)}
                description={description}
                onOpen={() => onOpenDatabase(key)}
              />
            ))}
          </div>
        </MenuGroup>
      </div>
    </main>
  );
}
