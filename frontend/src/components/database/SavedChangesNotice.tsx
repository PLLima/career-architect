import {
  BriefcaseBusiness,
  CheckCircle2,
  Database,
  FolderGit2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { announce } from '../../utils/announce';
import { countOf } from '../../utils/countOf';
import { DismissButton } from '../ui/DismissButton';
import type { BaselineRebuildStrategy } from './baselineImpact';
import {
  type ChangeGroup,
  type SavedChange,
  changeLocation,
  describeChange,
  groupChanges,
  nextSteps,
  savedText,
} from './savedChanges';
import type { DatabaseNavKey } from './sectionMeta';

interface SavedChangesNoticeProps {
  /** Every change saved since the notice was last dismissed, oldest first. */
  changes: readonly SavedChange[];
  onDismiss: () => void;
  onRequestBaselineRebuild: (strategy: BaselineRebuildStrategy) => void;
  /** Opens a Career Database view: LinkedIn, GitHub or the changed section. */
  onOpen: (view: DatabaseNavKey) => void;
  /** The view on screen, whose button would do nothing. */
  currentView?: DatabaseNavKey;
  /** Offers to open the last change in the Career Database (from the Career Intake). */
  showInDatabase?: boolean;
  testId: string;
}

const linkedSkillsText = (count: number) =>
  count > 0 ? ` and linked ${countOf(count, 'new skill')}` : '';

function ChangeText({ group, single }: { group: ChangeGroup; single: boolean }) {
  const { verb, section } = describeChange(group.change, single, group.count);
  return (
    <>
      {verb}
      {section && (
        <>
          {' '}
          <strong>{section}</strong>
        </>
      )}
    </>
  );
}

const primaryClass =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90';
const accentClass =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-accent/40 bg-surface-panel px-3 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent/10';
const plainClass =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary hover:border-accent';

/**
 * Confirms what was saved to the Career Database and offers, once for every
 * change, what to do next: recreate the baseline documents they affect, copy
 * them to LinkedIn, or review the GitHub profile for new projects.
 */
export function SavedChangesNotice(props: SavedChangesNoticeProps) {
  // A new change brings back the rebuilds already asked for.
  return <Notice key={props.changes.length} {...props} />;
}

function Notice({
  changes,
  onDismiss,
  onRequestBaselineRebuild,
  onOpen,
  currentView,
  showInDatabase = false,
  testId,
}: SavedChangesNoticeProps) {
  const [requested, setRequested] = useState<ReadonlySet<BaselineRebuildStrategy>>(new Set());
  const spoken = savedText(changes);
  useEffect(() => {
    announce(spoken);
  }, [spoken]);

  const last = changes[changes.length - 1];
  if (!last) {
    return null;
  }
  const steps = nextSteps(changes);
  const rebuild = (strategy: BaselineRebuildStrategy) => {
    setRequested((prev) => new Set(prev).add(strategy));
    onRequestBaselineRebuild(strategy);
  };
  const groups = groupChanges(changes);
  const single = groups.length === 1;
  const actions = [
    steps.generalist && !requested.has('generalist_online_resume') && (
      <button
        key="generalist"
        type="button"
        onClick={() => rebuild('generalist_online_resume')}
        className={primaryClass}
      >
        <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
        Recreate Generalist Resume
      </button>
    ),
    steps.masterCv && !requested.has('master_cv') && (
      <button key="master" type="button" onClick={() => rebuild('master_cv')} className={accentClass}>
        <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
        Recreate Master CV
      </button>
    ),
    steps.linkedin && currentView !== 'linkedin' && (
      <button key="linkedin" type="button" onClick={() => onOpen('linkedin')} className={plainClass}>
        <BriefcaseBusiness aria-hidden="true" className="h-3.5 w-3.5" />
        Open LinkedIn export
      </button>
    ),
    steps.github && currentView !== 'github' && (
      <button key="github" type="button" onClick={() => onOpen('github')} className={plainClass}>
        <FolderGit2 aria-hidden="true" className="h-3.5 w-3.5" />
        Open GitHub section
      </button>
    ),
    showInDatabase && (
      <button
        key="database"
        type="button"
        onClick={() => onOpen(changeLocation(last))}
        className={plainClass}
      >
        <Database aria-hidden="true" className="h-3.5 w-3.5" />
        View in Career Database
      </button>
    ),
  ].filter(Boolean);

  return (
    <section
      aria-label="Saved changes"
      data-testid={testId}
      className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          <div className="cursor-text select-text space-y-1">
            {single ? (
              <p className="font-semibold text-success">
                <ChangeText group={groups[0]} single />
                {' in your Career Database'}
                {linkedSkillsText(groups[0].createdSkillsCount)}.
                {groups[0].change.note && ` ${groups[0].change.note}`}
              </p>
            ) : (
              <>
                <p className="font-semibold text-success">
                  Saved {changes.length} changes to your Career Database:
                </p>
                <ul className="list-disc space-y-0.5 pl-4 text-success">
                  {groups.map((group, index) => (
                    <li key={index}>
                      <ChangeText group={group} single={false} />
                      {linkedSkillsText(group.createdSkillsCount)}
                      {group.change.note && `. ${group.change.note}`}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {steps.rebuildText && <p className="text-success">{steps.rebuildText}</p>}
            {steps.linkedinText && <p className="text-success">{steps.linkedinText}</p>}
          </div>
        </div>
        <DismissButton
          label="Dismiss saved changes"
          onClick={onDismiss}
          className="text-success hover:bg-emerald-500/15"
        />
      </div>
      {actions.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </section>
  );
}
