import {
  Database,
  FolderGit2,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  Paperclip,
  Send,
} from 'lucide-react';
import { type ClipboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  EmbeddedItemDeleteResponse,
  IntakeCommitResponse,
  IntakeDraft,
  IntakeEntryDraft,
  IntakeTarget,
  ProfessionalProfile,
  ProfessionalProfileResponse,
  ProfileSectionCounts,
} from '../../api/profileTypes';
import type { GeminiTier, HealthResponse, LLMProvider } from '../../api/types';
import { countOf } from '../../utils/countOf';
import { fileToDataUrl } from '../../utils/fileEncoding';
import {
  type LinkState,
  READING_A_LINK,
  isReadingLink,
  linkRows,
  linksIn,
  repositoryOf,
  unreadLinksHint,
} from '../../utils/pastedLinks';
import { appendStarAnswerTemplate } from '../../utils/starFollowUps';
import { resolveProfileLocale } from '../../utils/translationReference';
import {
  canReadLocalPaths,
  getTransferAttachments,
  isOpaquePaste,
  readDesktopClipboard,
} from '../../utils/localAttachments';
import { AttachmentChips } from '../AttachmentChips';
import { ClearInputs } from '../ClearInputs';
import { ErrorAlertBanner } from '../ErrorAlertBanner';
import { PastedLinks } from '../PastedLinks';
import { useKeptAttachments } from '../../hooks/useKeptAttachments';
import { useKeptCopy } from '../../hooks/useKeptCopy';
import { useFileDropTarget } from '../../hooks/useFileDropTarget';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { useAttachedLinks } from '../../hooks/useLinkReader';
import { submitShortcutLabel, useTextHistory } from '../../hooks/useTextHistory';
import {
  type Attachment,
  toAttachmentChip,
  useAttachmentList,
} from '../../hooks/useAttachmentList';
import type { ClearedBy } from '../../hooks/useClearableInputs';
import type {
  BaselineRebuildRecommendation,
  BaselineRebuildStrategy,
} from '../database/baselineImpact';
import { ReferenceLocaleContext } from '../database/referenceLocaleContext';
import { SavedChangesNotice } from '../database/SavedChangesNotice';
import {
  type SavedChange,
  sectionChange,
  taglineAboutChange,
} from '../database/savedChanges';
import type { DatabaseNavKey } from '../database/sectionMeta';
import { IntakeCoreCard } from './IntakeCoreCard';
import { GitHubImportDialog } from './GitHubImportDialog';
import { IntakeDeleteCard } from './IntakeDeleteCard';
import { IntakeDraftCard } from './IntakeDraftCard';
import { CommitAllBar } from './CommitAllBar';
import { type DraftRound, loadUnsavedIntake, withEdits } from './unsavedIntake';
import { useCommitAll } from './useCommitAll';
import { errorMessage as describeError } from '../../utils/errorMessage';
import { DismissButton } from '../ui/DismissButton';
import { togglePillClass } from '../ui/togglePill';
import { UNSAVED_INTAKE_KEY } from '../../utils/workKeys';

const INTAKE_SECTIONS: ReadonlyArray<{
  value: IntakeTarget;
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
  { value: 'profileCore', label: 'Tagline & About' },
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
  /** Names what came back from the last session, and nothing once work goes on. */
  onRestored?: (parts: string[]) => void;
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
  onRestored,
}: MultimodalIntakeViewProps) {
  const [unsaved] = useState(() =>
    loadUnsavedIntake(INTAKE_SECTIONS.map(({ value }) => value)),
  );
  const [notes, setNotes] = useState(unsaved.notes);
  // For a card that is closed once its entry is saved, while somebody goes on typing.
  const latestNotes = useRef(notes);
  useEffect(() => {
    latestNotes.current = notes;
  }, [notes]);
  // Draft one entry for each chosen section; none lets the assistant choose.
  const [targetSections, setTargetSections] = useState<IntakeTarget[]>(unsaved.targetSections);
  const attachmentList = useAttachmentList({
    maxImages: MAX_INTAKE_IMAGES,
    maxDocuments: MAX_INTAKE_DOCUMENTS,
  });
  const attachments = attachmentList.items;
  const links = useAttachedLinks(
    attachmentList,
    (url, signal) => api.readLink(url, signal),
    'attached',
  );
  const readingLink = isReadingLink(links);
  const foundLinks = useMemo(() => {
    const names = new Set(attachments.map(({ name }) => name.toLowerCase()));
    const imported = linksIn(notes).flatMap((url) => {
      const name = repositoryOf(url)?.split('/')[1].toLowerCase();
      return name && names.has(`github-${name}.md`)
        ? [[url, { phase: 'imported' }] as [string, LinkState]]
        : [];
    });
    return linkRows(notes, new Map([...links.states, ...imported]), { importsRepositories: true });
  }, [notes, attachments, links.states]);
  const unreadHint = unreadLinksHint(foundLinks);
  const [cleared, setCleared] = useState<{
    by: ClearedBy;
    notes: string;
    targetSections: IntakeTarget[];
    attachments: Attachment[];
  } | null>(null);
  const attachmentsBack = useKeptAttachments('intake', attachmentList);
  useEffect(() => {
    const drafts = unsaved.draftRound?.drafts.length ?? 0;
    onRestored?.([
      ...(unsaved.notes.trim() ? ['your notes'] : []),
      ...attachmentsBack,
      ...(drafts > 0 ? [countOf(drafts, 'draft')] : []),
    ]);
  }, [unsaved, attachmentsBack, onRestored]);
  const [drafting, setDrafting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedGeminiTier, setFailedGeminiTier] = useState<GeminiTier | null>(
    null,
  );
  // The entries drafted by the last request, each reviewed in its own card.
  // The ref mirrors it for card callbacks that finish after an await.
  const [draftRound, setDraftRoundState] = useState(unsaved.draftRound);
  const draftRoundRef = useRef(unsaved.draftRound);
  // What was changed in its cards by hand, by the key of each draft.
  const [edits, setEdits] = useState<Readonly<Record<number, IntakeDraft['item']>>>({});
  useKeptCopy(
    UNSAVED_INTAKE_KEY,
    useMemo(
      () =>
        notes.trim() || draftRound
          ? { notes, targetSections, draftRound: draftRound && withEdits(draftRound, edits) }
          : null,
      [notes, targetSections, draftRound, edits],
    ),
  );
  const keepEdit = (key: number) => (item: IntakeDraft['item']) =>
    setEdits((prev) => ({ ...prev, [key]: item }));
  const roundIdRef = useRef(0);
  // What was saved from the current round of drafts.
  const [savedChanges, setSavedChanges] = useState<SavedChange[]>([]);

  const { committingAll, stoppedAt, commitAll, registerCard } = useCommitAll();
  // The assistant's reply to the last request.
  const [assistantReply, setAssistantReply] = useState('');

  const setDraftRound = (next: DraftRound | null) => {
    draftRoundRef.current = next;
    setDraftRoundState(next);
  };

  const toggleTargetSection = (section: IntakeTarget) => {
    setTargetSections((prev) =>
      prev.includes(section)
        ? prev.filter((value) => value !== section)
        : INTAKE_SECTIONS.map(({ value }) => value).filter(
            (value) => value === section || prev.includes(value),
          ),
    );
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // The import is open: "" for the list, or the repository of a link in the notes.
  const [githubImport, setGithubImport] = useState<string | null>(null);

  const attaching = attachments.some((item) => item.phase === 'attaching');
  const documentSlots =
    MAX_INTAKE_DOCUMENTS -
    attachments.filter((item) => item.kind !== 'image' && !item.attachFailed && !item.link).length;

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
    drafting
      ? { hint: 'Wait for the current draft to finish.' }
      : {
          hint: 'Screenshots, certificates and documents are attached to your notes.',
          onDrop: ({ files, paths, text }) => {
            if (files.length > 0 || paths.length > 0) {
              attachTransfer(files, paths);
            } else if (text) {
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
    if (readingLink) {
      setErrorMessage('Wait for the page of the link, or stop reading it.');
      return;
    }
    const toSend = attachmentList
      .getItems()
      .filter((item): item is typeof item & { file: File } => Boolean(item.file));
    // What was read already goes with the notes.
    const pages = attachmentList.getItems().filter(({ link }) => link);
    if (!notes.trim() && toSend.length === 0 && pages.length === 0) {
      setErrorMessage(
        'Enter career notes or attach at least one screenshot, certificate, or document.',
      );
      return;
    }

    setDrafting(true);
    onRestored?.([]);
    setErrorMessage(null);
    setSavedChanges([]);
    setAssistantReply('');
    const sendingIds = [...toSend, ...pages].map((item) => item.id);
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
          [...encoded.filter((entry) => !entry.error).map(({ item }) => item), ...pages].map(
            ({ id }) => id,
          ),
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
        notes: [notes, ...pages.map(({ result }) => result)].filter(Boolean).join('\n\n'),
        target_sections: targetSections,
        images,
        files,
        provider: activeProvider,
        ...(activeTier === 'free' ? { gemini_tier: 'free' as const } : {}),
      });
      attachmentList.patch(sendingIds, { phase: 'processed', detail: 'Read for the draft' });
      roundIdRef.current += 1;
      setAssistantReply(response.message ?? '');
      setEdits({});
      setDraftRound(
        response.drafts.length === 0
          ? null
          : {
              id: roundIdRef.current,
              providerUsed: response.provider_used,
              modelUsed: response.model_used,
              notes,
              hasSaved: false,
              drafts: response.drafts.map((draft, index) => ({ key: index, draft })),
            },
      );
      setFailedGeminiTier(null);
    } catch (err) {
      attachmentList.patch(sendingIds, { phase: 'attached' });
      setFailedGeminiTier(activeTier);
      setErrorMessage(
        describeError(err, 'Unable to draft career entry.'),
      );
    } finally {
      setDrafting(false);
    }
  };

  const canDraft =
    !drafting &&
    !attaching &&
    !readingLink &&
    !committingAll &&
    (notes.trim() !== '' || attachments.some((item) => item.file ?? item.link));
  const notesInput = useTextHistory<HTMLTextAreaElement>({
    value: notes,
    onChange: setNotes,
    onSubmit: () => {
      if (canDraft) {
        void executeDraft();
      }
    },
  });

  // The button of a link is gone once its repository is attached.
  useFocusWhenGone(githubImport !== null, notesInput.ref);

  /** Add the draft's STAR questions to the notes and focus the first answer. */
  const handleAnswerStarGaps = (questions: readonly string[]) => {
    const { text, caret } = appendStarAnswerTemplate(notes, questions);
    setNotes(text);
    requestAnimationFrame(() => {
      const el = notesInput.ref.current;
      if (!el) {
        return;
      }
      el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const clearInputs = (by: ClearedBy) => {
    const files = attachmentList.getItems();
    if (!latestNotes.current.trim() && files.length === 0) {
      return;
    }
    setCleared({ by, notes: latestNotes.current, targetSections, attachments: files });
    setNotes('');
    setTargetSections([]);
    attachmentList.clear();
    onRestored?.([]);
  };

  const undoClear = () => {
    if (cleared) {
      setNotes(cleared.notes);
      setTargetSections(cleared.targetSections);
      attachmentList.restore(cleared.attachments);
      setCleared(null);
    }
  };

  /**
   * Close the round's card `key`. With the last one, notes and attachments have done their
   * work if a draft was saved and nothing was added since the drafts were written.
   */
  const removeDraft = (key: number, saved: boolean) => {
    const round = draftRoundRef.current;
    if (!round) {
      return;
    }
    onRestored?.([]);
    const hasSaved = round.hasSaved || saved;
    const remaining = round.drafts.filter((entry) => entry.key !== key);
    setDraftRound(remaining.length > 0 ? { ...round, hasSaved, drafts: remaining } : null);
    const isAllUsed =
      latestNotes.current === round.notes &&
      !readingLink &&
      attachmentList.getItems().every(({ phase }) => phase === 'processed');
    if (remaining.length === 0 && hasSaved && isAllUsed) {
      clearInputs('saving');
    }
  };

  const recordChange = (key: number, change: SavedChange) => {
    setSavedChanges((prev) => [...prev, change]);
    removeDraft(key, true);
  };

  const handleCommitted = (key: number, res: IntakeCommitResponse) => {
    onProfileSynced(res.profile, res.counts);
    const action = res.updated ? 'updated' : 'added';
    recordChange(
      key,
      sectionChange(res.section, action, res.item, {
        createdSkillsCount: res.created_skill_ids.length,
      }),
    );
  };

  const handleDeleted = (
    key: number,
    draft: IntakeEntryDraft,
    res: EmbeddedItemDeleteResponse,
  ) => {
    onProfileSynced(res.profile, res.counts);
    recordChange(key, sectionChange(res.section, 'removed', draft.item));
  };

  const handleCoreSaved = (
    key: number,
    res: ProfessionalProfileResponse,
    rebuild: BaselineRebuildRecommendation | null,
  ) => {
    onProfileSynced(res.profile, res.counts);
    recordChange(key, taglineAboutChange(rebuild));
  };

  const referenceLocale = resolveProfileLocale(profile?.metadata?.defaultLanguage);
  const draftCount = draftRound?.drafts.length ?? 0;
  const hasInputs = notes.trim() !== '' || attachments.length > 0;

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
                Career Intake
              </p>
              <h2 className="cursor-text select-text text-xl font-bold tracking-tight text-text-primary">
                Draft Trilingual Career Records from Notes, Images &amp; PDFs
              </h2>
              <p className="mt-1 cursor-text select-text text-xs text-text-muted">
                Describe a new internship, project, award, or course — paste
                screenshots or drop certificates and documents — or ask whether a
                section is up to date. Personal details
                are masked before anything reaches the cloud, and Local Mode
                keeps everything on this computer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenDatabase()}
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

          {savedChanges.length > 0 && (
            <SavedChangesNotice
              testId="intake-commit-banner"
              changes={savedChanges}
              onDismiss={() => setSavedChanges([])}
              onRequestBaselineRebuild={onRequestBaselineRebuild}
              onOpen={onOpenDatabase}
              showInDatabase
            />
          )}

          <section
            className="rounded-2xl border border-border-subtle bg-surface-panel p-5 shadow-xs"
          >
            <div className="mb-2 flex flex-wrap items-center">
              <label
                htmlFor="intake-notes-input"
                className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"
              >
                <MessageSquarePlus className="h-4 w-4 text-accent" />
                Career Update Notes &amp; Evidence
              </label>
              <ClearInputs
                hasInputs={hasInputs}
                clearedBy={hasInputs ? null : (cleared?.by ?? null)}
                what="notes and attachments"
                doneNote="Cleared after saving."
                disabled={drafting || attaching || readingLink || committingAll}
                onClear={() => clearInputs('request')}
                onUndo={undoClear}
              />
            </div>
            <div
              role="group"
              aria-labelledby="intake-target-sections-label"
              className="mb-3 flex flex-wrap items-center gap-1.5"
            >
              <span
                id="intake-target-sections-label"
                className="mr-1 text-[11px] font-medium text-text-muted"
              >
                Target sections:
              </span>
              <button
                type="button"
                aria-pressed={targetSections.length === 0}
                title="Let the assistant choose; it can draft one record into several sections"
                onClick={() => setTargetSections([])}
                className={togglePillClass(targetSections.length === 0)}
              >
                Auto-detect
              </button>
              {INTAKE_SECTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={targetSections.includes(value)}
                  onClick={() => toggleTargetSection(value)}
                  className={togglePillClass(targetSections.includes(value))}
                >
                  {label}
                </button>
              ))}
            </div>

            <textarea
              id="intake-notes-input"
              rows={5}
              {...notesInput}
              onPaste={handlePaste}
              placeholder="Example: Just won 2nd place at the Paris Quant Hackathon (2026-05) with a C++ and Python order-book simulator achieving 120k ticks/sec... (Paste screenshots with Ctrl+V or drop PDFs/certificates here)"
              className="w-full resize-y rounded-xl border border-border-subtle bg-surface-base px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />

            <PastedLinks
              found={foundLinks}
              links={links}
              field={notesInput.ref}
              disabled={drafting}
              onImport={setGithubImport}
            />
            <AttachmentChips
              label="Attachments"
              processingLabel="Reading…"
              onRemove={attachmentList.remove}
              onRetry={attachmentList.retry}
              items={attachments.filter(({ link }) => !link).map(toAttachmentChip)}
            />

            {unreadHint && !drafting && (
              <p
                data-testid="intake-unread-links-hint"
                className="mt-3 cursor-text select-text text-[11px] text-text-muted"
              >
                {unreadHint}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  aria-label="Attach images, PDFs or notes"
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
                <button
                  type="button"
                  disabled={drafting}
                  title="Attach public repositories (README and metadata) to draft projects from"
                  onClick={() => setGithubImport('')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary disabled:opacity-50"
                >
                  <FolderGit2 className="h-3.5 w-3.5" />
                  Import from GitHub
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
                    : readingLink
                      ? READING_A_LINK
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

          {githubImport !== null && (
            <GitHubImportDialog
              api={api}
              slots={documentSlots}
              onAttach={(files) => reportAttachErrors(attachmentList.addFiles(files))}
              linked={githubImport}
              onClose={() => setGithubImport(null)}
            />
          )}

          {assistantReply && (
            <section
              role="status"
              aria-label="Assistant reply"
              className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-surface-panel p-4"
            >
              <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <p className="min-w-0 flex-1 cursor-text select-text whitespace-pre-line text-xs leading-relaxed text-text-primary">
                {assistantReply}
              </p>
              <DismissButton label="Dismiss reply" onClick={() => setAssistantReply('')} />
            </section>
          )}

          {draftRound && (
            <div className="space-y-4">
              {draftCount > 1 && (
                <CommitAllBar
                  drafts={draftRound.drafts}
                  committing={committingAll}
                  stoppedAt={stoppedAt}
                  onCommitAll={commitAll}
                />
              )}
              {draftRound.drafts.map(({ key, draft }, index) => {
                const positionLabel =
                  draftCount > 1 ? `${index + 1} of ${draftCount}` : undefined;
                if (draft.section === 'profileCore') {
                  return (
                    <IntakeCoreCard
                      ref={registerCard(key)}
                      key={`${draftRound.id}-${key}`}
                      api={api}
                      profile={profile}
                      draft={draft}
                      providerUsed={draftRound.providerUsed}
                      modelUsed={draftRound.modelUsed}
                      positionLabel={positionLabel}
                      onEdit={keepEdit(key)}
                      onSaved={(res, rebuild) => handleCoreSaved(key, res, rebuild)}
                      onDiscard={() => removeDraft(key, false)}
                      onAnswerStarGaps={handleAnswerStarGaps}
                    />
                  );
                }
                return draft.action === 'delete' ? (
                  <IntakeDeleteCard
                    ref={registerCard(key)}
                    key={`${draftRound.id}-${key}`}
                    api={api}
                    draft={draft}
                    positionLabel={positionLabel}
                    onDeleted={(res) => handleDeleted(key, draft, res)}
                    onDiscard={() => removeDraft(key, false)}
                  />
                ) : (
                  <IntakeDraftCard
                    ref={registerCard(key)}
                    key={`${draftRound.id}-${key}`}
                    api={api}
                    profile={profile}
                    draft={draft}
                    providerUsed={draftRound.providerUsed}
                    modelUsed={draftRound.modelUsed}
                    positionLabel={positionLabel}
                    onEdit={keepEdit(key)}
                    onCommitted={(res) => handleCommitted(key, res)}
                    onDiscard={() => removeDraft(key, false)}
                    onAnswerStarGaps={handleAnswerStarGaps}
                    onOpenDatabase={onOpenDatabase}
                  />
                );
              })}
            </div>
          )}
        </div>
      </main>
    </ReferenceLocaleContext.Provider>
  );
}
