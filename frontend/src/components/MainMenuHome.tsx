import {
  ArrowRight,
  ClipboardList,
  Clock,
  FileCode2,
  Hourglass,
  type LucideIcon,
  MessageSquarePlus,
  Newspaper,
  PencilLine,
} from 'lucide-react';
import { type ReactNode, useId, useMemo } from 'react';
import type { Overview, ProfessionalProfile, ProfileSectionCounts } from '../api/profileTypes';
import { SITUATION_LABELS } from '../utils/applicationStatus';
import { countOf } from '../utils/countOf';
import { dayOrTime } from '../utils/localTime';
import { DATABASE_NAV_ICONS } from './database/databaseNavIcons';
import { countGaps } from './database/entryGaps';
import { FormattedCareerText } from './database/RichTextEditor';
import {
  type DatabaseNavKey,
  databaseNavLabel,
  PROFILE_SECTIONS,
  pickLocalized,
} from './database/sectionMeta';
import { Fact } from './ui/Fact';
import { Pill } from './ui/Pill';
import { TONES, type Tone } from './ui/tones';

interface MainMenuHomeProps {
  profile: ProfessionalProfile | null;
  counts: ProfileSectionCounts | null;
  /** What waits, and when jobs were last looked for; nothing until it is known. */
  overview: Overview | null;
  studioBusy: boolean;
  onOpenStudio: () => void;
  onOpenIntake: () => void;
  onOpenApplications: () => void;
  onOpenDigest: () => void;
  onOpenDatabase: (section: DatabaseNavKey) => void;
}

/** The card of a list, as a button: only what there is to see at a glance, and one way in. */
const cardClass = (tone: Tone) =>
  `group cursor-pointer rounded-xl border border-l-4 border-border-subtle bg-surface-panel text-left transition hover:border-y-accent/50 hover:border-r-accent/50 ${TONES[tone].edge}`;

interface PlaceProps {
  icon: LucideIcon;
  title: string;
  description: string;
  onOpen: () => void;
}

interface WorkPlaceProps extends PlaceProps {
  /** Color of the left edge. A pill says the same. */
  tone?: Tone;
  /** What there is to know before it is opened: pills or a fact. */
  children?: ReactNode;
}

/** One of the places where work starts, with what waits there. */
function WorkPlace({
  icon: Icon,
  title,
  description,
  tone = 'neutral',
  children,
  onOpen,
}: WorkPlaceProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${cardClass(tone)} flex items-start gap-3 p-4 sm:p-5`}
    >
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-text-primary">{title}</span>{' '}
        {children && (
          <>
            <span className="mt-1.5 mb-2 flex flex-wrap items-center gap-1.5 text-xs text-text-secondary *:cursor-pointer *:select-none">
              {children}
            </span>{' '}
          </>
        )}
        <span className="mt-1 block text-xs leading-relaxed text-text-muted">{description}</span>
      </span>
      <ArrowRight
        aria-hidden="true"
        className="mt-1 h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-0.5"
      />
    </button>
  );
}

/** A place that is looked at now and then: smaller, and without a color of its own. */
function SmallPlace({ icon: Icon, title, description, onOpen }: PlaceProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${cardClass('neutral')} flex items-start gap-3 p-3.5`}
    >
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-elevated text-text-secondary">
        <Icon aria-hidden="true" className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-text-primary">{title}</span>{' '}
        <span className="mt-1 block text-xs leading-relaxed text-text-muted">{description}</span>
      </span>
    </button>
  );
}

interface SectionPlaceProps {
  section: DatabaseNavKey;
  /** How many entries it has; nothing before they are loaded, or where there is only one. */
  count?: ReactNode;
  /** How many of them still need something. */
  gaps: number;
  onOpen: () => void;
}

/** One part of the Career Database: how much is in it, and how much of that is not complete. */
function SectionPlace({ section, count, gaps, onOpen }: SectionPlaceProps) {
  const Icon = DATABASE_NAV_ICONS[section];
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${cardClass('neutral')} flex flex-col gap-1 px-3 py-2.5`}
    >
      <span className="flex min-h-5 w-full items-center gap-2">
        <Icon aria-hidden="true" className="hidden h-4 w-4 shrink-0 text-text-muted sm:block" />
        <span className="min-w-0 flex-1 text-xs font-medium wrap-anywhere text-text-secondary group-hover:text-text-primary">
          {databaseNavLabel(section)}
        </span>{' '}
        {count !== undefined && (
          <span className="text-base font-semibold leading-tight tabular-nums text-text-primary">
            {count}
          </span>
        )}
      </span>
      {gaps > 0 && (
        <>
          {/* Two numbers in a row are hard to tell apart when they are read aloud. */}
          <span className="sr-only">; </span>
          <span className="flex items-center gap-2 text-[11px] leading-tight text-text-secondary">
            {/* Below the icon, so that the words begin where the name does. */}
            <span aria-hidden="true" className="flex shrink-0 justify-center sm:w-4">
              <span className={`h-2 w-2 rounded-full ${TONES.yours.dot}`} />
            </span>
            {gaps} to complete
          </span>
        </>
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
  overview,
  studioBusy,
  onOpenStudio,
  onOpenIntake,
  onOpenApplications,
  onOpenDigest,
  onOpenDatabase,
}: MainMenuHomeProps) {
  const tagline = pickLocalized(profile?.i18n_strings?.tagline, 'en');
  const gaps = useMemo(() => profile && countGaps(profile), [profile]);
  const yourTurn = overview?.your_turn ?? 0;
  const waiting = overview?.waiting ?? 0;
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
      className="relative flex-1 overflow-y-auto bg-surface-base px-4 py-6 sm:px-6 sm:py-8"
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
            <WorkPlace
              icon={FileCode2}
              title="Document Studio"
              description="Write targeted resumes, cover letters, networking handouts and CVs in English, French and Portuguese, then edit them and check the PDF."
              tone={studioBusy ? 'theirs' : 'neutral'}
              onOpen={onOpenStudio}
            >
              {studioBusy && (
                <Pill icon={Hourglass} tone="theirs">
                  Generation running
                </Pill>
              )}
            </WorkPlace>
            <WorkPlace
              icon={MessageSquarePlus}
              title="Career Intake"
              description="Describe what is new in your own words, or add screenshots, files and GitHub repositories, and review the drafted entries before you save them."
              onOpen={onOpenIntake}
            />
            <WorkPlace
              icon={ClipboardList}
              title="Applications"
              description={`${applications} stands, what happened since, and the documents, job posting, answers and notes that belong to it.`}
              tone={yourTurn > 0 ? 'yours' : waiting > 0 ? 'theirs' : 'neutral'}
              onOpen={onOpenApplications}
            >
              {yourTurn + waiting > 0 && (
                <>
                  {yourTurn > 0 && (
                    <Pill icon={PencilLine} tone="yours">
                      {`${SITUATION_LABELS.mine}: ${yourTurn}`}
                    </Pill>
                  )}{' '}
                  {waiting > 0 && (
                    <Pill icon={Hourglass} tone="theirs">
                      {`${SITUATION_LABELS.theirs}: ${waiting}`}
                    </Pill>
                  )}
                </>
              )}
            </WorkPlace>
            <WorkPlace
              icon={Newspaper}
              title="Job Digest"
              description="New jobs that fit what you look for, read from the public lists of employers and job sites. It needs no AI and costs nothing."
              onOpen={onOpenDigest}
            >
              {overview?.last_look_at && (
                <Fact icon={Clock}>
                  {`Last look ${dayOrTime(overview.last_look_at)}`}
                </Fact>
              )}
            </WorkPlace>
          </div>
        </MenuGroup>

        <MenuGroup title="Career Database">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
            {(['core', ...PROFILE_SECTIONS.map((section) => section.key)] as const).map((key) => (
              <SectionPlace
                key={key}
                section={key}
                count={
                  key === 'core' ? undefined : (counts?.[key] ?? <span aria-hidden="true">–</span>)
                }
                gaps={key === 'core' ? 0 : (gaps?.[key] ?? 0)}
                onOpen={() => onOpenDatabase(key)}
              />
            ))}
          </div>
        </MenuGroup>

        <MenuGroup title="Documents, media and profiles">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {places.map(({ key, description }) => (
              <SmallPlace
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
