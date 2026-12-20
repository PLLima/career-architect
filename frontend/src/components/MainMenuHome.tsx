import {
  Archive,
  ArrowRight,
  Database,
  FileCode2,
  MessageSquarePlus,
  Sparkles,
} from 'lucide-react';
import type {
  ProfessionalProfile,
  ProfileSectionCounts,
} from '../api/profileTypes';
import { FormattedCareerText } from './database/RichTextEditor';
import {
  PROFILE_SECTIONS,
  pickLocalized,
  type DatabaseNavKey,
} from './database/sectionMeta';

interface MainMenuHomeProps {
  profile: ProfessionalProfile | null;
  counts: ProfileSectionCounts | null;
  studioBusy: boolean;
  onOpenStudio: () => void;
  onOpenDatabase: (section?: DatabaseNavKey) => void;
  onOpenIntake?: () => void;
}

export function MainMenuHome({
  profile,
  counts,
  studioBusy,
  onOpenStudio,
  onOpenDatabase,
  onOpenIntake,
}: MainMenuHomeProps) {
  const displayName = profile?.name?.trim() || 'Career Architect';
  const tagline =
    pickLocalized(profile?.i18n_strings?.tagline, 'en') ||
    'Structured career knowledge base and privacy-first document pipeline.';
  const totalSavedDocs = (counts?.resumes ?? 0) + (counts?.coverLetters ?? 0);

  return (
    <main
      data-testid="main-menu-home"
      className="flex-1 overflow-y-auto bg-surface-base px-6 py-8"
    >
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="space-y-1.5">
          <p className="cursor-text select-text font-mono text-[11px] uppercase tracking-wider text-accent">
            Main Menu
          </p>
          <h2 className="cursor-text select-text text-2xl font-bold tracking-tight text-text-primary">
            {displayName}
          </h2>
          <p className="cursor-text select-text max-w-2xl text-sm text-text-secondary">
            <FormattedCareerText text={tagline} />
          </p>
        </header>

        <section
          aria-label="Primary workspaces"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          <button
            type="button"
            onClick={onOpenStudio}
            className="group flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface-panel p-6 text-left transition hover:border-accent hover:shadow-md"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                  <FileCode2 className="h-5 w-5" />
                </span>
                {studioBusy && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                    Generation running
                  </span>
                )}
              </div>
              <div>
                <h3 className="text-base font-semibold text-text-primary">
                  Document Studio
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">
                  Generate targeted ATS resumes, cover letters, in-person networking handouts, and multilingual baseline CVs (EN / FR / PT-BR) with live LaTeX editing and PDF preview.
                </p>
              </div>
            </div>
            <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
              <span>Launch Document Studio</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenDatabase()}
            className="group flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface-panel p-6 text-left transition hover:border-accent hover:shadow-md"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                  <Database className="h-5 w-5" />
                </span>
                {counts && (
                  <span className="rounded-full bg-surface-elevated px-2.5 py-0.5 font-mono text-[11px] text-text-secondary">
                    {counts.projects} projects • {counts.experiences} exp • {counts.skills} skills
                  </span>
                )}
              </div>
              <div>
                <h3 className="text-base font-semibold text-text-primary">
                  Career Database &amp; Portfolio Manager
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">
                  Browse and edit your profile, 9 multilingual career sections, profile media, and every saved resume and cover letter.
                </p>
              </div>
            </div>
            <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
              <span>Open Career Database</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </div>
          </button>

          {onOpenIntake && (
            <button
              type="button"
              onClick={onOpenIntake}
              className="group flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface-panel p-6 text-left transition hover:border-accent hover:shadow-md"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <MessageSquarePlus className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-surface-elevated px-2.5 py-0.5 font-mono text-[11px] text-text-secondary">
                    EN • FR • PT-BR
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-semibold text-text-primary">
                    Multimodal Career Intake
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-text-muted">
                    Describe new experiences in your own words, paste screenshots or drop certificates and notes, and get polished entries in English, French and Portuguese with skills linked automatically.
                  </p>
                </div>
              </div>
              <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                <span>Start Career Intake</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          )}
        </section>

        <section aria-label="Database collections snapshot" className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wider text-text-muted">
              Registered Career Records
            </h3>
            <button
              type="button"
              onClick={() => onOpenDatabase('documents')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-accent"
            >
              <Archive className="h-3.5 w-3.5" />
              Saved Documents ({totalSavedDocs})
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {PROFILE_SECTIONS.map((sec) => (
              <button
                key={sec.key}
                type="button"
                onClick={() => onOpenDatabase(sec.key)}
                className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface-panel p-3.5 text-left transition hover:border-accent"
              >
                <span className="text-xs font-medium text-text-secondary">
                  {sec.label}
                </span>
                <span className="mt-2 font-mono text-lg font-bold text-text-primary">
                  {counts ? counts[sec.key] : '—'}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => onOpenDatabase('documents')}
              className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface-panel p-3.5 text-left transition hover:border-accent"
            >
              <span className="text-xs font-medium text-text-secondary">
                Saved Docs
              </span>
              <span className="mt-2 font-mono text-lg font-bold text-text-primary">
                {counts ? totalSavedDocs : '—'}
              </span>
            </button>
          </div>
        </section>

        <footer className="flex items-center gap-2 rounded-xl border border-border-subtle bg-surface-panel/60 px-4 py-3 text-xs text-text-muted">
          <Sparkles className="h-4 w-4 shrink-0 text-accent" />
          <span className="cursor-text select-text">
            Phase 2 workspace active: switching between Main Menu, Document Studio, and Career Database keeps your in-progress Studio drafts, LaTeX edits, and PDF previews preserved in memory.
          </span>
        </footer>
      </div>
    </main>
  );
}
