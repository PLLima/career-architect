import {
  CheckCircle2,
  Code2,
  CopyCheck,
  Database,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  type ClipboardEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { StudioApiClient } from '../../api/client';
import {
  PROFILE_LOCALES,
  type IntakeDraftResponse,
  type ProfessionalProfile,
  type ProfileLocale,
  type ProfileSectionCounts,
  type ProfileSectionName,
  type SimilarEntry,
  type SuggestedSkillDraft,
} from '../../api/profileTypes';
import type { GeminiTier, HealthResponse, LLMProvider } from '../../api/types';
import {
  formatEnumLabel,
  getSkillBadgeClasses,
  isSoftSkillCategory,
} from '../../utils/careerRichText';
import { fileToDataUrl } from '../../utils/fileEncoding';
import { formatProviderLabel } from '../../utils/providerLabel';
import { appendStarAnswerTemplate } from '../../utils/starFollowUps';
import { resolveProfileLocale } from '../../utils/translationReference';
import {
  canReadLocalPaths,
  getTransferAttachments,
  isOpaquePaste,
  readDesktopClipboard,
} from '../../utils/localAttachments';
import { AttachmentChips } from '../AttachmentChips';
import { ErrorAlertBanner } from '../ErrorAlertBanner';
import { SelectMenu } from '../ui/SelectMenu';
import { useFileDropTarget } from '../../hooks/useFileDropTarget';
import { submitShortcutLabel, useTextHistory } from '../../hooks/useTextHistory';
import { toAttachmentChip, useAttachmentList } from '../../hooks/useAttachmentList';
import {
  type BaselineRebuildRecommendation,
  type BaselineRebuildStrategy,
  evaluateSectionBaselineImpact,
} from '../database/baselineImpact';
import { ReferenceLocaleContext } from '../database/referenceLocaleContext';
import { SectionFormFields } from '../database/SectionModalForms';
import { WebsiteSlotDialog } from '../database/WebsiteSlotDialog';
import { DuplicateEntryDialog } from '../database/DuplicateEntryDialog';
import { lookupSimilarEntries, mergeEntries } from '../../utils/similarEntries';
import {
  type WebsiteSlotConflict,
  findWebsiteSlotConflict,
  withoutWebsite,
} from '../../utils/websiteSlots';
import {
  type DatabaseNavKey,
  getSectionLabel,
  pickLocalized,
} from '../database/sectionMeta';

const INTAKE_SECTIONS: ReadonlyArray<{
  value: ProfileSectionName;
  label: string;
}> = [
  { value: 'projects', label: 'Projects' },
  { value: 'experiences', label: 'Experiences' },
  { value: 'education', label: 'Education' },
  { value: 'achievements', label: 'Achievements' },
  { value: 'volunteering', label: 'Volunteering' },
  { value: 'languages', label: 'Languages' },
  { value: 'interests', label: 'Interests' },
  { value: 'focusAreas', label: 'Focus Areas' },
];

/** Mirrors the sidecar's per-draft limits (`MAX_IMAGES_PER_REQUEST`, `MAX_INTAKE_FILES`). */
const MAX_INTAKE_IMAGES = 5;
const MAX_INTAKE_DOCUMENTS = 5;

interface MultimodalIntakeViewProps {
  api: StudioApiClient;
  profile: ProfessionalProfile | null;
  provider: LLMProvider;
  health: HealthResponse | null;
  onProviderChange: (next: LLMProvider) => void;
  onProfileSynced: (
    profile: ProfessionalProfile,
    counts: ProfileSectionCounts,
  ) => void;
  onRequestBaselineRebuild: (strategy: BaselineRebuildStrategy) => void;
  onOpenDatabase: (section?: DatabaseNavKey) => void;
}

export function MultimodalIntakeView({
  api,
  profile,
  provider,
  health,
  onProviderChange,
  onProfileSynced,
  onRequestBaselineRebuild,
  onOpenDatabase,
}: MultimodalIntakeViewProps) {
  const [notes, setNotes] = useState('');
  const [targetSection, setTargetSection] = useState<ProfileSectionName | ''>('');
  const attachmentList = useAttachmentList({
    maxImages: MAX_INTAKE_IMAGES,
    maxDocuments: MAX_INTAKE_DOCUMENTS,
  });
  const attachments = attachmentList.items;
  const [drafting, setDrafting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedGeminiTier, setFailedGeminiTier] = useState<GeminiTier | null>(
    null,
  );
  const [draft, setDraft] = useState<IntakeDraftResponse | null>(null);
  const [draftItem, setDraftItem] = useState<Record<string, unknown> | null>(
    null,
  );
  const [selectedSkillIndices, setSelectedSkillIndices] = useState<Set<number>>(
    new Set(),
  );
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [rawJsonOpen, setRawJsonOpen] = useState(false);
  const [rawJsonText, setRawJsonText] = useState('');
  const [rawJsonError, setRawJsonError] = useState<string | null>(null);
  const [commitBanner, setCommitBanner] = useState<{
    section: ProfileSectionName;
    createdSkillsCount: number;
    updated: boolean;
    rebuild: BaselineRebuildRecommendation | null;
  } | null>(null);
  // A drafted project that would exceed the website's project cap.
  const [slotConflict, setSlotConflict] = useState<WebsiteSlotConflict | null>(null);
  // Stored entries resembling the draft, awaiting the user's choice.
  const [duplicateMatches, setDuplicateMatches] = useState<SimilarEntry[] | null>(null);
  // The stored entry this draft will update (merged into it) instead of adding.
  const [updateTarget, setUpdateTarget] = useState<{
    match: SimilarEntry;
    draftBeforeMerge: Record<string, unknown>;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);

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

  const attaching = attachments.some((item) => item.phase === 'attaching');

  const reportAttachErrors = (errors: string[]) => {
    setErrorMessage(errors.length > 0 ? errors.join(' ') : null);
  };

  /** Attach files right away; paths copied from a file manager are read in the background. */
  const attachTransfer = (files: File[], paths: string[]) => {
    reportAttachErrors([...attachmentList.addFiles(files), ...attachmentList.addPaths(paths)]);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { files, paths } = getTransferAttachments(event.clipboardData);
    if (files.length > 0 || paths.length > 0) {
      event.preventDefault();
      attachTransfer(files, paths);
    } else if (canReadLocalPaths() && isOpaquePaste(event.clipboardData)) {
      // A screenshot or copied file the webview cannot see (Linux).
      event.preventDefault();
      void readDesktopClipboard().then((result) =>
        reportAttachErrors([...result.errors, ...attachmentList.addFiles(result.files)]),
      );
    }
  };

  useFileDropTarget(
    'intake',
    drafting || committing
      ? { hint: 'Wait for the current draft to finish.' }
      : {
          hint: 'Screenshots, certificates and documents are attached to your notes.',
          onDrop: (data) => {
            const { files, paths } = getTransferAttachments(data);
            if (files.length > 0 || paths.length > 0) {
              attachTransfer(files, paths);
              return;
            }
            const text = data.getData('text/plain').trim();
            if (text) {
              setNotes((prev) => (prev.trim() ? `${prev.trimEnd()}\n${text}` : text));
            }
          },
        },
  );

  const executeDraft = async (override?: {
    provider?: LLMProvider;
    geminiTier?: GeminiTier;
  }) => {
    const activeProvider = override?.provider ?? provider;
    const activeTier: GeminiTier | null =
      activeProvider === 'gemini' ? (override?.geminiTier ?? 'paid') : null;
    if (attachmentList.getItems().some((item) => item.phase === 'attaching')) {
      setErrorMessage('Wait for the attachments to finish attaching.');
      return;
    }
    const toSend = attachmentList
      .getItems()
      .filter((item): item is typeof item & { file: File } => Boolean(item.file));
    if (!notes.trim() && toSend.length === 0) {
      setErrorMessage(
        'Enter career notes or attach at least one screenshot, certificate, or document.',
      );
      return;
    }

    setDrafting(true);
    setErrorMessage(null);
    setCommitBanner(null);
    const sendingIds = toSend.map((item) => item.id);
    // Files are only read now, when the draft is requested.
    attachmentList.patch(sendingIds, { phase: 'processing', error: undefined });
    try {
      const encoded = await Promise.all(
        toSend.map(async (item) => {
          try {
            return { item, dataUrl: await fileToDataUrl(item.file) };
          } catch (err) {
            return {
              item,
              error: err instanceof Error ? err.message : `Could not read '${item.name}'`,
            };
          }
        }),
      );
      const unreadable = encoded.filter((entry) => entry.error);
      if (unreadable.length > 0) {
        for (const { item, error } of unreadable) {
          attachmentList.patch([item.id], { phase: 'error', attachFailed: false, error });
        }
        attachmentList.patch(
          encoded.filter((entry) => !entry.error).map(({ item }) => item.id),
          { phase: 'attached' },
        );
        setErrorMessage(
          `${unreadable.map((entry) => entry.error).join(' ')} Retry or remove the file, then draft again.`,
        );
        return;
      }
      const images = encoded
        .filter(({ item }) => item.kind === 'image')
        .map(({ dataUrl }) => dataUrl ?? '');
      const files = encoded
        .filter(({ item }) => item.kind !== 'image')
        .map(({ item, dataUrl }) => ({ filename: item.name, content_base64: dataUrl ?? '' }));
      const response = await api.draftCareerIntake({
        notes,
        target_section: targetSection || null,
        images,
        files,
        provider: activeProvider,
        ...(activeTier === 'free' ? { gemini_tier: 'free' as const } : {}),
      });
      attachmentList.patch(sendingIds, { phase: 'processed', detail: 'Read for the draft' });
      setDraft(response);
      setUpdateTarget(null);
      setDraftItem(response.item);
      setRawJsonText(JSON.stringify(response.item, null, 2));
      setRawJsonError(null);
      setSelectedSkillIndices(
        new Set(response.suggested_new_skills.map((_, idx) => idx)),
      );
      setFailedGeminiTier(null);
    } catch (err) {
      attachmentList.patch(sendingIds, { phase: 'attached' });
      setFailedGeminiTier(activeTier);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to draft career entry.',
      );
    } finally {
      setDrafting(false);
    }
  };

  const canDraft =
    !drafting && !attaching && (notes.trim() !== '' || attachments.some((item) => item.file));
  const notesInput = useTextHistory<HTMLTextAreaElement>({
    value: notes,
    onChange: setNotes,
    onSubmit: () => {
      if (canDraft) {
        void executeDraft();
      }
    },
  });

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
      setRawJsonError(
        err instanceof Error ? err.message : 'Invalid JSON syntax.',
      );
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

  /** Add the draft's STAR questions to the notes and focus the first answer. */
  const handleAnswerStarGaps = (questions: readonly string[]) => {
    const { text, caret } = appendStarAnswerTemplate(notes, questions);
    setNotes(text);
    requestAnimationFrame(() => {
      const el = notesRef.current;
      if (!el) {
        return;
      }
      el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  /**
   * Save the reviewed draft. A project that would exceed the website's project
   * cap first asks which shown project to hide (`hideOnWebsite`).
   */
  /**
   * Save the draft, asking first when needed: a new entry resembling a stored
   * one offers to update it instead, and a project beyond the website's cap
   * asks which shown project to hide.
   */
  const handleCommit = async (
    decisions: { duplicatesChecked?: boolean; hideOnWebsite?: string[] } = {},
    item: Record<string, unknown> | null = draftItem,
  ) => {
    if (!draft || !item || rawJsonError) {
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
    setErrorMessage(null);
    try {
      const approvedSkills: SuggestedSkillDraft[] =
        draft.suggested_new_skills.filter((_, idx) =>
          selectedSkillIndices.has(idx),
        );
      const res = await api.commitCareerIntake({
        section: draft.section,
        item,
        new_skills: approvedSkills,
        ...(hideOnWebsite?.length ? { hide_on_website: hideOnWebsite } : {}),
        ...(itemId ? { item_id: itemId } : {}),
      });
      onProfileSynced(res.profile, res.counts);
      const updated = Boolean(res.updated);
      const rebuild = evaluateSectionBaselineImpact(
        res.section,
        res.item,
        updated ? 'updated' : 'added',
      );
      setCommitBanner({
        section: res.section,
        createdSkillsCount: res.created_skill_ids.length,
        updated,
        rebuild,
      });
      setDraft(null);
      setUpdateTarget(null);
      setDraftItem(null);
      setNotes('');
      attachmentList.clear();
      setRawJsonOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to save the entry.',
      );
    } finally {
      setCommitting(false);
    }
  };

  // Projects and experiences edit their linked skills in the form's picker.
  const hasSkillPicker =
    draft?.section === 'projects' || draft?.section === 'experiences';
  const referenceLocale = resolveProfileLocale(profile?.metadata?.defaultLanguage);
  const starGaps = draft?.star_gaps ?? [];

  return (
    <ReferenceLocaleContext.Provider value={referenceLocale}>
      <main
        data-testid="multimodal-intake-view"
        className="flex-1 overflow-y-auto bg-surface-base px-6 py-6"
      >
        <div className="mx-auto max-w-5xl space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="cursor-text select-text font-mono text-[11px] uppercase tracking-wider text-accent">
                Multimodal Career Intake
              </p>
              <h2 className="cursor-text select-text text-xl font-bold tracking-tight text-text-primary">
                Draft Trilingual Career Records from Notes, Images &amp; PDFs
              </h2>
              <p className="mt-1 cursor-text select-text text-xs text-text-muted">
                Describe a new internship, project, award, or course — paste
                screenshots or drop certificates and documents. Personal details
                are masked before anything reaches the cloud, and Local Mode
                keeps everything on this computer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenDatabase('core')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary"
            >
              <Database className="h-3.5 w-3.5" />
              Open Career Database
            </button>
          </header>

          {errorMessage && (
            <div className="overflow-hidden rounded-xl border border-border-subtle">
              <ErrorAlertBanner
                message={errorMessage}
                provider={provider}
                geminiConfigured={health?.gemini_configured !== false}
                geminiFreeConfigured={health?.gemini_free_configured === true}
                geminiFreeModel={health?.gemini_free_model ?? null}
                failedGeminiTier={failedGeminiTier}
                canRetryAction={!drafting}
                providerDisabled={drafting}
                onRetryWithFreeTier={() => {
                  void executeDraft({ provider: 'gemini', geminiTier: 'free' });
                }}
                onRetryInLocalMode={() => {
                  onProviderChange('ollama');
                  void executeDraft({ provider: 'ollama' });
                }}
                onSwitchProvider={onProviderChange}
                onDismiss={() => setErrorMessage(null)}
              />
            </div>
          )}

          {commitBanner && (
            <section
              data-testid="intake-commit-banner"
              className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div className="space-y-1">
                    <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                      {commitBanner.updated ? 'Updated an entry in' : 'Saved a new entry to'}{' '}
                      <strong>{getSectionLabel(commitBanner.section)}</strong>{' '}
                      in your Career Database
                      {commitBanner.createdSkillsCount > 0
                        ? ` and linked ${commitBanner.createdSkillsCount} new skill${commitBanner.createdSkillsCount === 1 ? '' : 's'}.`
                        : '.'}
                    </p>
                    {commitBanner.rebuild && (
                      <p className="text-emerald-800/90 dark:text-emerald-300/90">
                        {commitBanner.rebuild.reason}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss saved banner"
                  onClick={() => setCommitBanner(null)}
                  className="rounded p-1 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {commitBanner.rebuild?.affectGeneralist && (
                  <button
                    type="button"
                    onClick={() =>
                      onRequestBaselineRebuild('generalist_online_resume')
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Recreate Generalist Resume
                  </button>
                )}
                {commitBanner.rebuild?.affectMasterCv && (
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
                  onClick={() => onOpenDatabase(commitBanner.section)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary hover:border-accent"
                >
                  View in Career Database
                </button>
              </div>
            </section>
          )}

          <section
            className="rounded-2xl border border-border-subtle bg-surface-panel p-5 shadow-xs"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="intake-notes-input"
                className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"
              >
                <MessageSquarePlus className="h-4 w-4 text-accent" />
                Career Update Notes &amp; Evidence
              </label>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="intake-target-section"
                  className="text-[11px] font-medium text-text-muted"
                >
                  Target section:
                </label>
                <SelectMenu<ProfileSectionName | ''>
                  id="intake-target-section"
                  variant="toolbar"
                  className="h-7 w-48"
                  value={targetSection}
                  onChange={setTargetSection}
                  options={[{ value: '', label: 'Auto-detect section' }, ...INTAKE_SECTIONS]}
                />
              </div>
            </div>

            <textarea
              ref={notesRef}
              id="intake-notes-input"
              rows={5}
              {...notesInput}
              onPaste={handlePaste}
              placeholder="Example: Just won 2nd place at the Paris Quant Hackathon (2026-05) with a C++ and Python order-book simulator achieving 120k ticks/sec... (Paste screenshots with Ctrl+V or drop PDFs/certificates here)"
              className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />

            <AttachmentChips
              label="Attachments"
              processingLabel="Reading…"
              onRemove={attachmentList.remove}
              onRetry={attachmentList.retry}
              items={attachments.map(toAttachmentChip)}
            />

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const chosen = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    reportAttachErrors(attachmentList.addFiles(chosen));
                  }}
                />
                <button
                  type="button"
                  disabled={drafting}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary disabled:opacity-50"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach Image / PDF / Notes
                </button>
                <span className="text-[11px] text-text-muted">
                  PNG, JPEG, WebP, PDF, TXT, MD, code
                </span>
              </div>

              <button
                type="button"
                disabled={!canDraft}
                title={
                  attaching
                    ? 'Waiting for attachments to finish attaching…'
                    : `Draft Entry (${submitShortcutLabel()})`
                }
                onClick={() => void executeDraft()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {drafting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Drafting trilingual record...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Draft Entry
                  </>
                )}
              </button>
            </div>
          </section>

          {draft && draftItem && (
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
                    <span
                      data-testid="intake-draft-provider-badge"
                      title="AI provider and model that drafted this entry"
                      className="cursor-text select-text rounded-full border border-border-subtle bg-surface-elevated px-2 py-0.5 text-[10px] text-text-muted"
                    >
                      {formatProviderLabel(draft.provider_used)} •{' '}
                      <span className="font-mono">{draft.model_used}</span>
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
                      onClick={() => handleAnswerStarGaps(starGaps)}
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
                    htmlFor="intake-raw-json"
                    className="block text-xs font-semibold text-text-primary"
                  >
                    Raw Entry JSON (advanced)
                  </label>
                  <textarea
                    id="intake-raw-json"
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

              {updateTarget && (
                <div
                  data-testid="intake-update-target"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs"
                >
                  <p className="flex min-w-0 items-center gap-2 text-text-primary">
                    <CopyCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="cursor-text select-text">
                      Updating <strong>“{updateTarget.match.label}”</strong>: the draft was
                      merged into it, so review the fields before saving.
                    </span>
                  </p>
                  <button
                    type="button"
                    disabled={committing}
                    onClick={() => {
                      updateDraftItem(updateTarget.draftBeforeMerge);
                      setUpdateTarget(null);
                    }}
                    className="cursor-pointer rounded-md px-2 py-1 font-medium text-accent hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Save as a new entry instead
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => {
                    setDraft(null);
                    setDraftItem(null);
                    setUpdateTarget(null);
                    setRawJsonOpen(false);
                  }}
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
          )}
        </div>
      </main>
      {slotConflict && draftItem && (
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
      {duplicateMatches && draft && draftItem && (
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
    </ReferenceLocaleContext.Provider>
  );
}
