import { ChevronDown, Loader2, Sparkles, Upload } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type {
  GitHubRepository,
  RepositoryPatch,
  RepositorySuggestion,
} from '../../api/githubTypes';
import {
  REPOSITORY_FIELDS,
  REPOSITORY_LIMITS,
  buildPatch,
  defaultPicks,
  draftFrom,
  fieldChanged,
  patchProblem,
  suggestionCount,
  type RepositoryDraft,
  type RepositoryField,
} from '../../utils/repositoryDetails';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { togglePillClass } from '../ui/togglePill';
import { primaryButton, secondaryButton } from './syncStyles';

interface RepositoryDetailsCardProps {
  repo: GitHubRepository;
  suggestion: RepositorySuggestion | undefined;
  expanded: boolean;
  onToggle: () => void;
  suggesting: boolean;
  /** True while another suggestion runs, so a second one cannot start. */
  suggestDisabled: boolean;
  onSuggest: () => void;
  canPublish: boolean;
  publishHint: string;
  /** Apply the patch on GitHub; resolves when GitHub answered, whatever it said. */
  onUpdate: (patch: RepositoryPatch) => Promise<void>;
}

const inputClass =
  'w-full rounded-lg border border-border-subtle bg-surface-panel px-2.5 py-1.5 text-xs text-text-primary focus:border-accent focus:outline-none';

const FIELD_LABELS = Object.fromEntries(
  REPOSITORY_FIELDS.map(({ key, label }) => [key, label]),
) as Record<RepositoryField, string>;

function StatusChip({ repo, suggestion }: Pick<RepositoryDetailsCardProps, 'repo' | 'suggestion'>) {
  if (!suggestion) {
    return null;
  }
  const count = suggestionCount(repo, suggestion);
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        count > 0 ? 'bg-accent/15 text-accent' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
      }`}
    >
      {count > 0 ? `${count} ${count === 1 ? 'suggestion' : 'suggestions'}` : 'Nothing to change'}
    </span>
  );
}

/** Sidebar sections GitHub only lets people toggle on its own page. */
function SidebarAdvice({
  repo,
  suggestion,
}: {
  repo: GitHubRepository;
  suggestion: RepositorySuggestion;
}) {
  const advice: [string, string][] = [
    ['Releases', suggestion.has_releases ? 'Show: it has releases.' : 'Hide: it has none yet.'],
    [
      'Deployments',
      suggestion.has_deployments ? 'Show: it has deployments.' : 'Hide: it has none yet.',
    ],
    ['Packages', 'Show only if you publish packages from it.'],
  ];
  return (
    <div className="rounded-lg border border-border-subtle bg-surface-panel px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="cursor-text select-text text-xs font-semibold text-text-primary">
          Sidebar sections
        </h4>
        <OpenLinkButton href={repo.html_url} label="Open on GitHub" subject={repo.name} />
      </div>
      <p className="mt-0.5 cursor-text select-text text-[11px] text-text-muted">
        GitHub only lets you change these on the repository’s page: open the gear next to About.
      </p>
      <dl className="mt-1.5 grid gap-x-3 gap-y-0.5 text-[11px] sm:grid-cols-[6rem_1fr]">
        {advice.map(([name, text]) => (
          <div key={name} className="contents">
            <dt className="font-medium text-text-secondary">{name}</dt>
            <dd className="cursor-text select-text text-text-primary">{text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** One detail: what GitHub shows today, the value to apply, and whether to apply it. */
function DetailRow({
  field,
  current,
  reason,
  changed,
  picked,
  onPick,
  children,
}: {
  field: RepositoryField;
  current: string;
  reason?: string;
  changed: boolean;
  picked: boolean;
  onPick: (picked: boolean) => void;
  children: ReactNode;
}) {
  const label = FIELD_LABELS[field];
  return (
    <fieldset className="space-y-1.5 rounded-lg border border-border-subtle bg-surface-panel px-3 py-2.5">
      <legend className="sr-only">{label}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs font-semibold text-text-primary has-disabled:cursor-default">
          <input
            type="checkbox"
            checked={picked && changed}
            disabled={!changed}
            onChange={(event) => onPick(event.target.checked)}
            aria-label={`Apply the new ${label.toLowerCase()}`}
            className="h-3.5 w-3.5 cursor-pointer accent-accent disabled:cursor-default"
          />
          {label}
        </label>
        <span className="text-[11px] text-text-muted">
          {!changed ? 'No change' : picked ? 'Will be updated' : 'Left as it is'}
        </span>
      </div>
      {changed && (
        <p className="cursor-text select-text text-[11px] text-text-muted">
          <span className="font-medium">Today:</span> {current || '(none)'}
        </p>
      )}
      {children}
      {reason && (
        <p className="cursor-text select-text text-[11px] italic text-text-secondary">{reason}</p>
      )}
    </fieldset>
  );
}

/**
 * One repository: its details today and, on demand, suggested ones. The user
 * edits them, picks which to apply, and confirms before anything is sent.
 */
export function RepositoryDetailsCard({
  repo,
  suggestion,
  expanded,
  onToggle,
  suggesting,
  suggestDisabled,
  onSuggest,
  canPublish,
  publishHint,
  onUpdate,
}: RepositoryDetailsCardProps) {
  const bodyId = useId();
  const [draft, setDraft] = useState<RepositoryDraft>(() => draftFrom(repo, suggestion));
  const [picks, setPicks] = useState<ReadonlySet<RepositoryField>>(() =>
    defaultPicks(repo, draftFrom(repo, suggestion)),
  );
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // New suggestions or an applied update replace what was being edited.
  const [source, setSource] = useState({ repo, suggestion });
  if (source.repo !== repo || source.suggestion !== suggestion) {
    const fresh = draftFrom(repo, suggestion);
    setSource({ repo, suggestion });
    setDraft(fresh);
    setPicks(defaultPicks(repo, fresh));
  }

  const pick = (field: RepositoryField, picked: boolean) => {
    setPicks((prev) => {
      const next = new Set(prev);
      if (picked) {
        next.add(field);
      } else {
        next.delete(field);
      }
      return next;
    });
  };
  const edit = (field: RepositoryField, value: Partial<RepositoryDraft>) => {
    setDraft((prev) => ({ ...prev, ...value }));
    pick(field, true);
  };

  const patch = buildPatch(repo, draft, picks);
  const picked = REPOSITORY_FIELDS.filter(({ key }) => patch[key] !== undefined);
  const problem = patchProblem(patch);
  const allTopics = [...new Set([...repo.topics, ...(suggestion?.topics ?? [])])];

  const apply = async () => {
    setBusy(true);
    await onUpdate(patch);
    setBusy(false);
    setConfirming(false);
  };

  const row = (field: RepositoryField, current: string, control: ReactNode) => (
    <DetailRow
      field={field}
      current={current}
      reason={suggestion?.reasons[field]}
      changed={fieldChanged(repo, draft, field)}
      picked={picks.has(field)}
      onPick={(value) => pick(field, value)}
    >
      {control}
    </DetailRow>
  );

  return (
    <li className="overflow-hidden rounded-xl border border-border-subtle bg-surface-base text-xs">
      <h4>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onToggle}
          className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-elevated/60"
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-text-primary">{repo.name}</span>
              {repo.project_label && (
                <span className="text-[11px] text-text-muted">Project: {repo.project_label}</span>
              )}
              {repo.archived && <span className="text-[11px] text-text-muted">Archived</span>}
              {repo.fork && <span className="text-[11px] text-text-muted">Fork</span>}
            </span>
            <span className="mt-0.5 block truncate font-normal text-text-secondary">
              {repo.description || 'No description'}
            </span>
          </span>
          {suggesting && (
            <Loader2 aria-label="Writing suggestions" className="h-4 w-4 animate-spin text-accent" />
          )}
          <StatusChip repo={repo} suggestion={suggestion} />
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-text-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </h4>

      <div id={bodyId} hidden={!expanded} className="space-y-2.5 border-t border-border-subtle p-3">
        {suggestion?.warnings.map((warning) => (
          <p
            key={warning}
            className="cursor-text select-text text-[11px] font-medium text-amber-700 dark:text-amber-400"
          >
            {warning}
          </p>
        ))}
        {row(
          'description',
          repo.description,
          <>
            <textarea
              aria-label="Description"
              value={draft.description}
              rows={3}
              onChange={(event) => edit('description', { description: event.target.value })}
              className={`${inputClass} resize-y`}
            />
            <p
              className={`text-right text-[11px] ${draft.description.trim().length > REPOSITORY_LIMITS.description ? 'font-semibold text-red-600 dark:text-red-400' : 'text-text-muted'}`}
            >
              {draft.description.trim().length} / {REPOSITORY_LIMITS.description}
            </p>
          </>,
        )}
        {row(
          'topics',
          repo.topics.join(', '),
          allTopics.length > 0 ? (
            <div role="group" aria-label="Topics to show" className="flex flex-wrap gap-1.5">
              {allTopics.map((topic) => {
                const shown = draft.topics.includes(topic);
                return (
                  <button
                    key={topic}
                    type="button"
                    aria-pressed={shown}
                    disabled={!shown && draft.topics.length >= REPOSITORY_LIMITS.topics}
                    onClick={() =>
                      edit('topics', {
                        topics: shown
                          ? draft.topics.filter((value) => value !== topic)
                          : [...draft.topics, topic],
                      })
                    }
                    className={togglePillClass(shown)}
                  >
                    {topic}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-text-muted">No topics yet.</p>
          ),
        )}
        {row(
          'homepage',
          repo.homepage,
          <input
            type="url"
            aria-label="Website"
            placeholder="https://"
            value={draft.homepage}
            onChange={(event) => edit('homepage', { homepage: event.target.value })}
            className={inputClass}
          />,
        )}
        {row(
          'name',
          repo.name,
          <>
            <input
              type="text"
              aria-label="Name"
              value={draft.name}
              spellCheck={false}
              onChange={(event) => edit('name', { name: event.target.value })}
              className={inputClass}
            />
            {fieldChanged(repo, draft, 'name') && (
              <p className="cursor-text select-text text-[11px] text-text-muted">
                A new name changes the repository’s address. GitHub redirects the old one, except
                for GitHub Pages sites.
              </p>
            )}
          </>,
        )}
        {suggestion && <SidebarAdvice repo={repo} suggestion={suggestion} />}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role={problem ? 'alert' : undefined} className="text-[11px] text-text-muted">
            {problem ||
              (picked.length > 0
                ? `To update: ${picked.map(({ label }) => label.toLowerCase()).join(', ')}`
                : 'Nothing picked to update.')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={suggestDisabled}
              onClick={onSuggest}
              className={secondaryButton}
            >
              {suggesting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {suggesting ? 'Writing…' : suggestion ? 'Suggest again' : 'Suggest improvements'}
            </button>
            <button
              type="button"
              disabled={!canPublish || picked.length === 0 || problem !== ''}
              title={canPublish ? undefined : publishHint}
              onClick={() => setConfirming(true)}
              className={primaryButton}
            >
              <Upload className="h-3.5 w-3.5" />
              Update on GitHub
            </button>
          </div>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Update ${repo.full_name} on GitHub?`}
          confirmLabel="Update"
          busy={busy}
          onConfirm={() => void apply()}
          onCancel={() => setConfirming(false)}
        >
          <dl className="space-y-1.5">
            {picked.map(({ key, label }) => {
              const value = patch[key];
              return (
                <div key={key}>
                  <dt className="font-semibold text-text-primary">New {label.toLowerCase()}</dt>
                  <dd>{(Array.isArray(value) ? value.join(', ') : value) || '(removed)'}</dd>
                </div>
              );
            })}
          </dl>
          {patch.name && repo.project_id && (
            <p className="mt-2">
              The link of your project “{repo.project_label}” will follow the new name.
            </p>
          )}
        </ConfirmDialog>
      )}
    </li>
  );
}
