import {
  CheckCircle2,
  Code2,
  CopyCheck,
  Loader2,
  MessageSquarePlus,
  Trash2,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import {
  PROFILE_LOCALES,
  type IntakeCommitResponse,
  type IntakeEntryDraft,
  type ProfessionalProfile,
  type ProfileLocale,
  type SimilarEntry,
  type SuggestedSkillDraft,
} from '../../api/profileTypes';
import {
  formatEnumLabel,
  getSkillBadgeClasses,
  isSoftSkillCategory,
} from '../../utils/careerRichText';
import { formatProviderLabel } from '../../utils/providerLabel';
import { lookupSimilarEntries, mergeEntries } from '../../utils/similarEntries';
import {
  type WebsiteSlotConflict,
  findWebsiteSlotConflict,
  withoutWebsite,
} from '../../utils/websiteSlots';
import { DuplicateEntryDialog } from '../database/DuplicateEntryDialog';
import { SectionFormFields } from '../database/SectionModalForms';
import { WebsiteSlotDialog } from '../database/WebsiteSlotDialog';
import { type DatabaseNavKey, getSectionLabel, pickLocalized } from '../database/sectionMeta';

interface IntakeDraftCardProps {
  api: StudioApiClient;
  profile: ProfessionalProfile | null;
  draft: IntakeEntryDraft;
  providerUsed: string;
  modelUsed: string;
  /** e.g. "1 of 2" when one request drafted several entries. */
  positionLabel?: string;
  onCommitted: (result: IntakeCommitResponse) => void;
  onDiscard: () => void;
  /** Add the STAR follow-up questions to the notes. */
  onAnswerStarGaps: (questions: readonly string[]) => void;
  onOpenDatabase: (section?: DatabaseNavKey) => void;
}

interface CommitDecisions {
  /** The user chose to add the entry even though a similar one exists. */
  duplicatesChecked?: boolean;
  /** Shown projects to hide so the website stays within its project cap. */
  hideOnWebsite?: string[];
}

/**
 * Review and commit one drafted Career Intake entry: the same form as the
 * Career Database, its suggested skills, the raw JSON, and the checks run
 * before saving (similar stored entries, the website's project cap).
 */
export function IntakeDraftCard({
  api,
  profile,
  draft,
  providerUsed,
  modelUsed,
  positionLabel,
  onCommitted,
  onDiscard,
  onAnswerStarGaps,
  onOpenDatabase,
}: IntakeDraftCardProps) {
  const rawJsonId = useId();
  const [draftItem, setDraftItem] = useState<Record<string, unknown>>(draft.item);
  const [selectedSkillIndices, setSelectedSkillIndices] = useState<Set<number>>(
    () => new Set(draft.suggested_new_skills.map((_, idx) => idx)),
  );
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [rawJsonOpen, setRawJsonOpen] = useState(false);
  const [rawJsonText, setRawJsonText] = useState(() => JSON.stringify(draft.item, null, 2));
  const [rawJsonError, setRawJsonError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  // A drafted project that would exceed the website's project cap.
  const [slotConflict, setSlotConflict] = useState<WebsiteSlotConflict | null>(null);
  // Stored entries resembling the draft, awaiting the user's choice.
  const [duplicateMatches, setDuplicateMatches] = useState<SimilarEntry[] | null>(null);
  // The stored entry this draft updates: one the notes asked to change, or a
  // similar one the user chose (with the draft merged in, which can be undone).
  const [updateTarget, setUpdateTarget] = useState<{
    match: SimilarEntry;
    draftBeforeMerge: Record<string, unknown> | null;
  } | null>(() =>
    draft.action === 'update' && draft.item_id
      ? {
          match: {
            item_id: draft.item_id,
            label: draft.item_label || draft.item_id,
            score: 1,
            identical: false,
          },
          draftBeforeMerge: null,
        }
      : null,
  );

  const skillById = useMemo(() => {
    const map = new Map<string, { name: string; isSoft: boolean }>();
    for (const sk of profile?.skills ?? []) {
      map.set(sk._id, {
        name: pickLocalized(sk.name, activeLocale) || sk._id,
        isSoft: isSoftSkillCategory(sk.category),
      });
    }
    return map;
  }, [profile, activeLocale]);

  const updateDraftItem = (nextItem: Record<string, unknown>) => {
    setDraftItem(nextItem);
    setRawJsonText(JSON.stringify(nextItem, null, 2));
    setRawJsonError(null);
  };

  const handleApplyRawJson = (nextText: string) => {
    setRawJsonText(nextText);
    try {
      const parsed: unknown = JSON.parse(nextText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        setDraftItem(parsed as Record<string, unknown>);
        setRawJsonError(null);
      } else {
        setRawJsonError('JSON root must be an object.');
      }
    } catch (err) {
      setRawJsonError(err instanceof Error ? err.message : 'Invalid JSON syntax.');
    }
  };

  const toggleSuggestedSkill = (index: number) => {
    setSelectedSkillIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  /**
   * Save the draft, asking first when needed: a new entry resembling a stored
   * one offers to update it instead, and a project beyond the website's cap
   * asks which shown project to hide.
   */
  const handleCommit = async (
    decisions: CommitDecisions = {},
    item: Record<string, unknown> = draftItem,
  ) => {
    if (rawJsonError) {
      return;
    }
    const itemId = updateTarget?.match.item_id;
    if (!itemId && !decisions.duplicatesChecked) {
      setCommitting(true);
      const matches = await lookupSimilarEntries(api, draft.section, item);
      setCommitting(false);
      if (matches.length > 0) {
        setDuplicateMatches(matches);
        return;
      }
    }
    const { hideOnWebsite } = decisions;
    if (draft.section === 'projects' && hideOnWebsite === undefined) {
      const conflict = findWebsiteSlotConflict(profile, item, itemId);
      if (conflict) {
        setSlotConflict(conflict);
        return;
      }
    }
    setCommitting(true);
    setCommitError(null);
    try {
      const approvedSkills: SuggestedSkillDraft[] = draft.suggested_new_skills.filter((_, idx) =>
        selectedSkillIndices.has(idx),
      );
      const res = await api.commitCareerIntake({
        section: draft.section,
        item,
        new_skills: approvedSkills,
        ...(hideOnWebsite?.length ? { hide_on_website: hideOnWebsite } : {}),
        ...(itemId ? { item_id: itemId } : {}),
      });
      onCommitted(res);
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : 'Failed to save the entry.');
      setCommitting(false);
    }
  };

  // Projects and experiences edit their linked skills in the form's picker.
  const hasSkillPicker = draft.section === 'projects' || draft.section === 'experiences';
  const starGaps = draft.star_gaps ?? [];

  return (
    <>
      <section
        data-testid="intake-draft-review"
        className="space-y-4 rounded-2xl border border-accent/40 bg-surface-panel p-5 shadow-sm"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="intake-draft-section-badge"
                className="cursor-text select-text rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent"
              >
                {getSectionLabel(draft.section)}
              </span>
              {draft.action === 'update' && (
                <span className="cursor-text select-text rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                  Update
                </span>
              )}
              {positionLabel && (
                <span className="cursor-text select-text text-[11px] font-medium text-text-muted">
                  {positionLabel}
                </span>
              )}
              <span
                data-testid="intake-draft-provider-badge"
                title="AI provider and model that drafted this entry"
                className="cursor-text select-text rounded-full border border-border-subtle bg-surface-elevated px-2 py-0.5 text-[10px] text-text-muted"
              >
                {formatProviderLabel(providerUsed)} •{' '}
                <span className="font-mono">{modelUsed}</span>
              </span>
            </div>
            <p className="cursor-text select-text text-xs text-text-secondary">
              {draft.rationale}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="Draft locale tabs"
              className="inline-flex rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
            >
              {PROFILE_LOCALES.map((loc) => (
                <button
                  key={loc}
                  type="button"
                  role="tab"
                  aria-selected={activeLocale === loc}
                  onClick={() => setActiveLocale(loc)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase transition ${
                    activeLocale === loc
                      ? 'bg-accent text-white'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {loc}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRawJsonOpen((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-text-secondary hover:border-accent hover:text-text-primary"
            >
              <Code2 className="h-3.5 w-3.5" />
              {rawJsonOpen ? 'Hide JSON' : 'Raw JSON'}
            </button>
          </div>
        </div>

        {starGaps.length > 0 && (
          <div
            data-testid="intake-star-gaps"
            className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs"
          >
            <p className="cursor-text select-text font-semibold text-amber-900 dark:text-amber-200">
              Add the missing details to make this entry stronger (STAR:
              Situation, Task, Action, Result)
            </p>
            <ul className="list-disc space-y-1 pl-4 text-amber-900/90 dark:text-amber-100/90">
              {starGaps.map((question) => (
                <li key={question} className="cursor-text select-text">
                  {question}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="cursor-text select-text text-[11px] text-amber-900/80 dark:text-amber-200/80">
                Results are never made up: answer in your notes, then
                draft again.
              </p>
              <button
                type="button"
                onClick={() => onAnswerStarGaps(starGaps)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-600/40 bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition hover:border-amber-600 dark:text-amber-200"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Answer in notes
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4">
          <SectionFormFields
            section={draft.section}
            draft={draftItem}
            activeLocale={activeLocale}
            skills={profile?.skills ?? []}
            onSetField={(key, value) =>
              updateDraftItem({ ...draftItem, [key]: value })
            }
            onSetNested={(parent, key, value) =>
              updateDraftItem({
                ...draftItem,
                [parent]: {
                  ...(draftItem[parent] && typeof draftItem[parent] === 'object'
                    ? (draftItem[parent] as Record<string, unknown>)
                    : {}),
                  [key]: value,
                },
              })
            }
          />
        </div>

        {!hasSkillPicker && draft.matched_skill_ids.length > 0 && (
          <div className="space-y-1.5">
            <p className="cursor-text select-text text-xs font-semibold text-text-primary">
              Linked Existing Skills
            </p>
            <div className="flex flex-wrap gap-1.5">
              {draft.matched_skill_ids.map((sid) => {
                const meta = skillById.get(sid);
                return (
                  <span
                    key={sid}
                    className={`cursor-text select-text rounded-md px-2 py-0.5 text-[11px] font-medium ${getSkillBadgeClasses(
                      meta?.isSoft ?? false,
                    )}`}
                  >
                    {meta?.name ?? sid}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {draft.suggested_new_skills.length > 0 && (
          <div className="space-y-2 rounded-xl border border-border-subtle bg-surface-base p-3.5">
            <p className="cursor-text select-text text-xs font-semibold text-text-primary">
              Suggested New Skills to Create &amp; Link
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {draft.suggested_new_skills.map((sk, idx) => {
                const checked = selectedSkillIndices.has(idx);
                const isSoft = isSoftSkillCategory(sk.category);
                return (
                  <label
                    key={`${sk.name.en}-${idx}`}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface-panel px-3 py-2 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSuggestedSkill(idx)}
                      className="accent-accent"
                    />
                    <span className="font-medium text-text-primary">
                      {pickLocalized(sk.name, activeLocale)}
                    </span>
                    <span
                      className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium ${getSkillBadgeClasses(
                        isSoft,
                      )}`}
                    >
                      {formatEnumLabel(sk.subCategory || sk.category)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {rawJsonOpen && (
          <div className="space-y-1.5">
            <label
              htmlFor={rawJsonId}
              className="block text-xs font-semibold text-text-primary"
            >
              Raw Entry JSON (advanced)
            </label>
            <textarea
              id={rawJsonId}
              rows={10}
              value={rawJsonText}
              onChange={(e) => handleApplyRawJson(e.target.value)}
              className="w-full rounded-lg border border-border-subtle bg-surface-base p-3 font-mono text-[11px] text-text-primary focus:border-accent focus:outline-none"
            />
            {rawJsonError && (
              <p className="text-xs text-red-500">{rawJsonError}</p>
            )}
          </div>
        )}

        {commitError && (
          <p
            role="alert"
            className="cursor-text select-text rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300"
          >
            {commitError}
          </p>
        )}

        {updateTarget && (
          <div
            data-testid="intake-update-target"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs"
          >
            <p className="flex min-w-0 items-center gap-2 text-text-primary">
              <CopyCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="cursor-text select-text">
                Updating <strong>“{updateTarget.match.label}”</strong>
                {updateTarget.draftBeforeMerge
                  ? ': the draft was merged into it, so review the fields before saving.'
                  : ' as your notes asked: review the changes before saving.'}
              </span>
            </p>
            {updateTarget.draftBeforeMerge && (
              <button
                type="button"
                disabled={committing}
                onClick={() => {
                  if (updateTarget.draftBeforeMerge) {
                    updateDraftItem(updateTarget.draftBeforeMerge);
                  }
                  setUpdateTarget(null);
                }}
                className="cursor-pointer rounded-md px-2 py-1 font-medium text-accent hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Save as a new entry instead
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
          <button
            type="button"
            disabled={committing}
            onClick={onDiscard}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Discard Draft
          </button>
          <button
            type="button"
            disabled={committing || Boolean(rawJsonError)}
            onClick={() => void handleCommit()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {committing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                {updateTarget ? 'Update in Career Database' : 'Commit to Career Database'}
              </>
            )}
          </button>
        </div>
      </section>
      {slotConflict && (
        <WebsiteSlotDialog
          conflict={slotConflict}
          projectName={pickLocalized(
            draftItem.name as Record<string, string> | undefined,
            activeLocale,
          )}
          locale={activeLocale}
          onConfirm={(hideIds) => {
            setSlotConflict(null);
            void handleCommit({ duplicatesChecked: true, hideOnWebsite: hideIds });
          }}
          onKeepOffWebsite={() => {
            setSlotConflict(null);
            const offWebsite = withoutWebsite(draftItem);
            updateDraftItem(offWebsite);
            void handleCommit({ duplicatesChecked: true, hideOnWebsite: [] }, offWebsite);
          }}
          onCancel={() => setSlotConflict(null)}
        />
      )}
      {duplicateMatches && (
        <DuplicateEntryDialog
          sectionLabel={getSectionLabel(draft.section)}
          matches={duplicateMatches}
          onUpdate={(match) => {
            const stored = (
              (profile?.[draft.section] ?? []) as unknown as Record<string, unknown>[]
            ).find((entry) => entry._id === match.item_id);
            setDuplicateMatches(null);
            setUpdateTarget({ match, draftBeforeMerge: draftItem });
            updateDraftItem(mergeEntries(stored ?? {}, draftItem));
          }}
          onAddAnyway={() => {
            setDuplicateMatches(null);
            void handleCommit({ duplicatesChecked: true });
          }}
          onOpenExisting={() => {
            setDuplicateMatches(null);
            onOpenDatabase(draft.section);
          }}
          onClose={() => setDuplicateMatches(null)}
        />
      )}
    </>
  );
}
