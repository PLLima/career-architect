import {
  CheckCircle2,
  Code2,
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
  type DragEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { StudioApiClient } from '../../api/client';
import {
  PROFILE_LOCALES,
  type IntakeDraftResponse,
  type LocalizedArray,
  type LocalizedString,
  type ProfessionalProfile,
  type ProfileLocale,
  type ProfileSectionCounts,
  type ProfileSectionName,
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
import {
  SUPPORTED_ATTACHMENTS_HINT,
  getAttachmentCategory,
  getAttachmentKind,
  getTransferAttachments,
  readLocalAttachmentPaths,
  type AttachmentCategory,
} from '../../utils/localAttachments';
import { AttachmentChips, type AttachmentStatus } from '../AttachmentChips';
import { ErrorAlertBanner } from '../ErrorAlertBanner';
import {
  type BaselineRebuildRecommendation,
  type BaselineRebuildStrategy,
  evaluateSectionBaselineImpact,
} from '../database/baselineImpact';
import { RichTextEditor } from '../database/RichTextEditor';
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

interface AttachedMedia {
  id: string;
  kind: 'image' | 'file';
  category: AttachmentCategory;
  filename: string;
  size: number;
  status: Exclude<AttachmentStatus, 'done'>;
  dataUrl?: string;
  error?: string;
}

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

function primaryTextKeyFor(section: ProfileSectionName): string {
  switch (section) {
    case 'projects':
      return 'name';
    case 'experiences':
    case 'interests':
    case 'focusAreas':
      return 'title';
    case 'education':
      return 'degree';
    case 'achievements':
      return 'event';
    case 'volunteering':
      return 'roleTitle';
    case 'languages':
      return 'language';
    case 'skills':
      return 'name';
  }
}

function summaryKeyFor(section: ProfileSectionName): string | null {
  switch (section) {
    case 'projects':
    case 'experiences':
    case 'education':
    case 'volunteering':
      return 'briefDescription';
    case 'interests':
    case 'focusAreas':
      return 'description';
    case 'achievements':
      return 'awardOrRole';
    case 'languages':
      return 'level';
    case 'skills':
      return null;
  }
}

function supportsBullets(section: ProfileSectionName): boolean {
  return (
    section === 'projects' ||
    section === 'experiences' ||
    section === 'education' ||
    section === 'volunteering'
  );
}

function getLocValue(
  item: Record<string, unknown>,
  field: string,
  locale: ProfileLocale,
): string {
  const map = item[field];
  if (!map || typeof map !== 'object') {
    return '';
  }
  return String((map as LocalizedString)[locale] ?? '');
}

function setLocValue(
  item: Record<string, unknown>,
  field: string,
  locale: ProfileLocale,
  value: string,
): Record<string, unknown> {
  const current =
    item[field] && typeof item[field] === 'object'
      ? { ...(item[field] as LocalizedString) }
      : {};
  current[locale] = value;
  return { ...item, [field]: current };
}

function getLocList(
  item: Record<string, unknown>,
  field: string,
  locale: ProfileLocale,
): string[] {
  const map = item[field];
  if (!map || typeof map !== 'object') {
    return [];
  }
  const arr = (map as LocalizedArray)[locale];
  return Array.isArray(arr) ? arr.map(String) : [];
}

function setLocList(
  item: Record<string, unknown>,
  field: string,
  locale: ProfileLocale,
  lines: string[],
): Record<string, unknown> {
  const current =
    item[field] && typeof item[field] === 'object'
      ? { ...(item[field] as LocalizedArray) }
      : {};
  current[locale] = lines;
  return { ...item, [field]: current };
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
  const [attachments, setAttachments] = useState<AttachedMedia[]>([]);
  // Files waiting to be read, processed one at a time (see `pumpQueue`).
  const queueRef = useRef<{ id: string; file: File }[]>([]);
  const pumpingRef = useRef(false);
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
    rebuild: BaselineRebuildRecommendation | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const attachmentsPending = attachments.some(
    (item) => item.status === 'queued' || item.status === 'processing',
  );

  const updateAttachment = (id: string, patch: Partial<AttachedMedia>) => {
    setAttachments((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  /** Read queued files sequentially so large batches never block the UI. */
  const pumpQueue = async () => {
    if (pumpingRef.current) {
      return;
    }
    pumpingRef.current = true;
    try {
      for (
        let next = queueRef.current.shift();
        next;
        next = queueRef.current.shift()
      ) {
        updateAttachment(next.id, { status: 'processing' });
        try {
          const dataUrl = await fileToDataUrl(next.file);
          updateAttachment(next.id, { status: 'ready', dataUrl });
        } catch (err) {
          updateAttachment(next.id, {
            status: 'error',
            error: err instanceof Error ? err.message : 'Could not read file',
          });
        }
      }
    } finally {
      pumpingRef.current = false;
    }
  };

  const removeAttachment = (id: string) => {
    queueRef.current = queueRef.current.filter((entry) => entry.id !== id);
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const clearAttachments = () => {
    queueRef.current = [];
    setAttachments([]);
  };

  const appendFiles = async (files: File[], extraErrors: string[] = []) => {
    const errors = [...extraErrors];
    const active = attachments.filter((item) => item.status !== 'error');
    let imageCount = active.filter((item) => item.kind === 'image').length;
    let documentCount = active.length - imageCount;
    const nextItems: AttachedMedia[] = [];
    for (const file of files) {
      const kind = getAttachmentKind(file.name, file.type);
      const category = getAttachmentCategory(file.name, file.type);
      if (!kind || !category) {
        errors.push(
          `Unsupported file '${file.name}'. Attach ${SUPPORTED_ATTACHMENTS_HINT}.`,
        );
        continue;
      }
      const isImage = kind === 'image';
      if (isImage ? imageCount >= MAX_INTAKE_IMAGES : documentCount >= MAX_INTAKE_DOCUMENTS) {
        errors.push(
          `Skipped '${file.name}': each draft takes up to ${MAX_INTAKE_IMAGES} images and ${MAX_INTAKE_DOCUMENTS} documents.`,
        );
        continue;
      }
      if (isImage) {
        imageCount += 1;
      } else {
        documentCount += 1;
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      nextItems.push({
        id,
        kind: isImage ? 'image' : 'file',
        category,
        filename: file.name || (isImage ? 'pasted-image.png' : 'document.txt'),
        size: file.size,
        status: 'queued',
      });
      queueRef.current.push({ id, file });
    }
    setErrorMessage(errors.length > 0 ? errors.join(' ') : null);
    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
      await pumpQueue();
    }
  };

  /** Attach real files, or read file-manager paths through the desktop app. */
  const attachTransfer = async (files: File[], paths: string[]) => {
    const native =
      paths.length > 0
        ? await readLocalAttachmentPaths(paths)
        : { files: [], errors: [] };
    await appendFiles([...files, ...native.files], native.errors);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { files, paths } = getTransferAttachments(event.clipboardData);
    if (files.length === 0 && paths.length === 0) {
      return; // Plain text paste.
    }
    event.preventDefault();
    void attachTransfer(files, paths);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const { files, paths } = getTransferAttachments(event.dataTransfer);
    if (files.length > 0 || paths.length > 0) {
      void attachTransfer(files, paths);
    }
  };

  const executeDraft = async (override?: {
    provider?: LLMProvider;
    geminiTier?: GeminiTier;
  }) => {
    const activeProvider = override?.provider ?? provider;
    const activeTier: GeminiTier | null =
      activeProvider === 'gemini' ? (override?.geminiTier ?? 'paid') : null;
    const readyAttachments = attachments.filter((a) => a.status === 'ready');
    if (!notes.trim() && readyAttachments.length === 0) {
      setErrorMessage(
        'Enter career notes or attach at least one screenshot, certificate, or document.',
      );
      return;
    }

    setDrafting(true);
    setErrorMessage(null);
    setCommitBanner(null);
    try {
      const images = readyAttachments
        .filter((a) => a.kind === 'image')
        .map((a) => a.dataUrl ?? '');
      const files = readyAttachments
        .filter((a) => a.kind === 'file')
        .map((a) => ({ filename: a.filename, content_base64: a.dataUrl ?? '' }));
      const response = await api.draftCareerIntake({
        notes,
        target_section: targetSection || null,
        images,
        files,
        provider: activeProvider,
        ...(activeTier === 'free' ? { gemini_tier: 'free' as const } : {}),
      });
      setDraft(response);
      setDraftItem(response.item);
      setRawJsonText(JSON.stringify(response.item, null, 2));
      setRawJsonError(null);
      setSelectedSkillIndices(
        new Set(response.suggested_new_skills.map((_, idx) => idx)),
      );
      setFailedGeminiTier(null);
    } catch (err) {
      setFailedGeminiTier(activeTier);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to draft career entry.',
      );
    } finally {
      setDrafting(false);
    }
  };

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

  const handleCommit = async () => {
    if (!draft || !draftItem || rawJsonError) {
      return;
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
        item: draftItem,
        new_skills: approvedSkills,
      });
      onProfileSynced(res.profile, res.counts);
      const rebuild = evaluateSectionBaselineImpact(
        res.section,
        res.item,
        'added',
      );
      setCommitBanner({
        section: res.section,
        createdSkillsCount: res.created_skill_ids.length,
        rebuild,
      });
      setDraft(null);
      setDraftItem(null);
      setNotes('');
      clearAttachments();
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

  const primaryField = draft ? primaryTextKeyFor(draft.section) : 'title';
  const summaryField = draft ? summaryKeyFor(draft.section) : null;
  const showBullets = draft ? supportsBullets(draft.section) : false;

  return (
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
                    Saved a new entry to{' '}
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
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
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
              <select
                id="intake-target-section"
                value={targetSection}
                onChange={(e) =>
                  setTargetSection(e.target.value as ProfileSectionName | '')
                }
                className="rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs text-text-primary focus:border-accent focus:outline-none"
              >
                <option value="">Auto-detect section</option>
                {INTAKE_SECTIONS.map((sec) => (
                  <option key={sec.value} value={sec.value}>
                    {sec.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <textarea
            id="intake-notes-input"
            rows={5}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onPaste={handlePaste}
            placeholder="Example: Just won 2nd place at the Paris Quant Hackathon (2026-05) with a C++ and Python order-book simulator achieving 120k ticks/sec... (Paste screenshots with Ctrl+V or drop PDFs/certificates here)"
            className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
          />

          <AttachmentChips
            label="Attachments"
            processingLabel="Reading…"
            onRemove={removeAttachment}
            items={attachments.map((att) => ({
              id: att.id,
              name: att.filename,
              category: att.category,
              size: att.size,
              status: att.status,
              previewUrl: att.kind === 'image' ? att.dataUrl : undefined,
              detail: att.error,
            }))}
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
                  void appendFiles(chosen);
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
                PNG, JPEG, WebP, PDF, TXT, MD
              </span>
            </div>

            <button
              type="button"
              disabled={
                drafting ||
                attachmentsPending ||
                (!notes.trim() && !attachments.some((a) => a.status === 'ready'))
              }
              title={attachmentsPending ? 'Waiting for attachments to finish reading…' : undefined}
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

            <div className="grid grid-cols-1 gap-4">
              <div>
                <label
                  htmlFor="intake-draft-title"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Title / Primary Heading ({activeLocale.toUpperCase()})
                </label>
                <input
                  id="intake-draft-title"
                  type="text"
                  value={getLocValue(draftItem, primaryField, activeLocale)}
                  onChange={(e) =>
                    updateDraftItem(
                      setLocValue(
                        draftItem,
                        primaryField,
                        activeLocale,
                        e.target.value,
                      ),
                    )
                  }
                  className="w-full rounded-lg border border-border-subtle bg-surface-base px-3 py-2 text-sm text-text-primary focus:border-accent focus:outline-none"
                />
              </div>

              {summaryField && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-primary">
                    Summary ({activeLocale.toUpperCase()})
                  </label>
                  <RichTextEditor
                    value={getLocValue(draftItem, summaryField, activeLocale)}
                    onChange={(nextVal) =>
                      updateDraftItem(
                        setLocValue(
                          draftItem,
                          summaryField,
                          activeLocale,
                          nextVal,
                        ),
                      )
                    }
                    multiline
                    minHeightClass="min-h-[4.5rem]"
                  />
                </div>
              )}

              {showBullets && (
                <div>
                  <label
                    htmlFor="intake-draft-bullets"
                    className="mb-1 block text-xs font-semibold text-text-primary"
                  >
                    Detailed Bullets — one per line ({activeLocale.toUpperCase()})
                  </label>
                  <textarea
                    id="intake-draft-bullets"
                    rows={4}
                    value={getLocList(
                      draftItem,
                      'detailedDescription',
                      activeLocale,
                    ).join('\n')}
                    onChange={(e) =>
                      updateDraftItem(
                        setLocList(
                          draftItem,
                          'detailedDescription',
                          activeLocale,
                          e.target.value
                            .split('\n')
                            .map((line) => line.trim())
                            .filter(Boolean),
                        ),
                      )
                    }
                    className="w-full rounded-lg border border-border-subtle bg-surface-base px-3 py-2 text-xs leading-relaxed text-text-primary focus:border-accent focus:outline-none"
                  />
                </div>
              )}
            </div>

            {draft.matched_skill_ids.length > 0 && (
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

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
              <button
                type="button"
                disabled={committing}
                onClick={() => {
                  setDraft(null);
                  setDraftItem(null);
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
                    Commit to Career Database
                  </>
                )}
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
