import { CheckCircle2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { IntakeTarget } from '../../api/profileTypes';
import {
  type BaselineRebuildRecommendation,
  type BaselineRebuildStrategy,
  mergeBaselineImpacts,
} from '../database/baselineImpact';
import { type DatabaseNavKey, getSectionLabel } from '../database/sectionMeta';

/** One change saved from the Career Intake's current round of drafts. */
export interface SavedIntakeChange {
  /** `profileCore`: the tagline and about. */
  section: IntakeTarget;
  action: 'added' | 'updated' | 'removed';
  createdSkillsCount: number;
  rebuild: BaselineRebuildRecommendation | null;
}

const SINGLE_CHANGE_TEXT: Record<SavedIntakeChange['action'], string> = {
  added: 'Saved a new entry to',
  updated: 'Updated an entry in',
  removed: 'Deleted an entry from',
};

const LIST_CHANGE_TEXT: Record<SavedIntakeChange['action'], string> = {
  added: 'New entry in',
  updated: 'Updated an entry in',
  removed: 'Deleted an entry from',
};

interface IntakeSavedBannerProps {
  changes: readonly SavedIntakeChange[];
  onDismiss: () => void;
  onRequestBaselineRebuild: (strategy: BaselineRebuildStrategy) => void;
  onOpenDatabase: (section?: DatabaseNavKey) => void;
}

/** "Updated an entry in Projects" / "Updated your tagline and about". */
function ChangeText({ change, single }: { change: SavedIntakeChange; single: boolean }) {
  if (change.section === 'profileCore') {
    return <>Updated your tagline and about</>;
  }
  const verb = (single ? SINGLE_CHANGE_TEXT : LIST_CHANGE_TEXT)[change.action];
  return (
    <>
      {verb} <strong>{getSectionLabel(change.section)}</strong>
    </>
  );
}

const linkedSkillsText = (count: number) =>
  count > 0 ? ` and linked ${count} new skill${count === 1 ? '' : 's'}` : '';

/**
 * Confirms what the Career Intake saved and offers to rebuild the baseline
 * documents those changes affect.
 */
export function IntakeSavedBanner({
  changes,
  onDismiss,
  onRequestBaselineRebuild,
  onOpenDatabase,
}: IntakeSavedBannerProps) {
  const rebuild = mergeBaselineImpacts(changes.map((change) => change.rebuild));
  const last = changes[changes.length - 1];
  if (!last) {
    return null;
  }

  return (
    <section
      data-testid="intake-commit-banner"
      className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="cursor-text select-text space-y-1">
            {changes.length === 1 ? (
              <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                <ChangeText change={last} single /> in your Career Database
                {linkedSkillsText(last.createdSkillsCount)}.
              </p>
            ) : (
              <>
                <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Saved {changes.length} changes to your Career Database:
                </p>
                <ul className="list-disc space-y-0.5 pl-4 text-emerald-900 dark:text-emerald-200">
                  {changes.map((change, index) => (
                    <li key={index}>
                      <ChangeText change={change} single={false} />
                      {linkedSkillsText(change.createdSkillsCount)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {rebuild && (
              <p className="text-emerald-800/90 dark:text-emerald-300/90">{rebuild.reason}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss saved banner"
          onClick={onDismiss}
          className="cursor-pointer rounded p-1 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {rebuild?.affectGeneralist && (
          <button
            type="button"
            onClick={() => onRequestBaselineRebuild('generalist_online_resume')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recreate Generalist Resume
          </button>
        )}
        {rebuild?.affectMasterCv && (
          <button
            type="button"
            onClick={() => onRequestBaselineRebuild('master_cv')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-accent/40 bg-surface-panel px-3 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent/10"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Recreate Master CV
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenDatabase(last.section === 'profileCore' ? 'core' : last.section)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary hover:border-accent"
        >
          View in Career Database
        </button>
      </div>
    </section>
  );
}
