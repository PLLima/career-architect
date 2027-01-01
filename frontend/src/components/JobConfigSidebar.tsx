import {
  Briefcase,
  Check,
  FileStack,
  Loader2,
  Paperclip,
  Sparkles,
  Users,
} from 'lucide-react';
import { useMemo, useRef } from 'react';
import type { LanguageCode, StartingResume } from '../api/types';
import { type AttachmentList, toAttachmentChip } from '../hooks/useAttachmentList';
import type { ClearedBy } from '../hooks/useClearableInputs';
import type { EarlierResumeState } from '../hooks/useEarlierResume';
import { useFileDropTarget } from '../hooks/useFileDropTarget';
import { submitShortcutLabel, useTextHistory } from '../hooks/useTextHistory';
import { countryName } from '../utils/countries';
import { canKeepEntries, keepsEntries } from '../utils/earlierResume';
import { extractLocalImagePathsFromText } from '../utils/fileEncoding';
import {
  ALL_BASELINE_LANGUAGES,
  type BaselineStrategyType,
  type StudioFormState,
  getMissingRequiredFields,
  isContextOptional,
  isNetworkingMode,
  getCountryLabel,
} from '../utils/formValidation';
import {
  hasContextAttachments,
  screenshotsMayFillFields,
} from '../utils/jobContextAttachments';
import {
  canReadLocalPaths,
  getTransferAttachments,
  isOpaquePaste,
  readDesktopClipboard,
} from '../utils/localAttachments';
import {
  type LinkReader,
  READING_A_LINK,
  isReadingLink,
  linkRows,
  unreadLinksHint,
} from '../utils/pastedLinks';
import { canStartFrom } from '../utils/startingResumes';
import { appendContextBlock } from '../utils/studioRequests';
import { hasJobDetails } from '../utils/unsavedDocuments';
import { AttachmentChips } from './AttachmentChips';
import { ClearInputs } from './ClearInputs';
import { KeepEntriesChoice } from './KeepEntriesChoice';
import { PastedLinks } from './PastedLinks';
import { StartFromChoice } from './StartFromChoice';
import { CountrySelect } from './ui/CountrySelect';
import { SelectMenu } from './ui/SelectMenu';

interface JobConfigSidebarProps {
  form: StudioFormState;
  isBusy: boolean;
  /** Attachments are being read for the run that is about to start. */
  isProcessingAttachments: boolean;
  className?: string;
  onChange: (patch: Partial<StudioFormState>) => void;
  /** The last Generalist Online Resume saved, whose entries the next one can keep. */
  earlierResume: EarlierResumeState;
  /** The earlier resumes for a position that the next one can start from, the best first. */
  startingResumes: readonly StartingResume[];
  /** Job context attachments, processed by the app when Generate is clicked. */
  attachments: AttachmentList;
  /** What reads the links in the job context, once somebody asks for it. */
  links: LinkReader;
  /** Report files that cannot be attached (unsupported, unreadable). */
  onImportError?: (message: string) => void;
  /** Why the details and attachments are empty, while they can be brought back. */
  clearedBy: ClearedBy | null;
  onClear: () => void;
  onUndoClear: () => void;
  /** How many documents the last run still misses, when it can go on; otherwise 0. */
  documentsLeft?: number;
  onContinue?: () => void;
  onRunFullPipeline: () => void;
}

/** Most characters of a title, a company and an event. */
const MAX_JOB_TEXT_CHARS = 200;

const BASELINE_STRATEGIES: {
  value: BaselineStrategyType;
  label: string;
  hint: string;
}[] = [
  {
    value: 'generalist_online_resume',
    label: 'Generalist Online Resume',
    hint: 'Always 1 page • no phone number • one per language • updates pllima.com',
  },
  {
    value: 'master_cv',
    label: 'Master Reference CV',
    hint: 'Several pages • all entries and skills • one per language',
  },
];

const LANGUAGES: { value: LanguageCode; label: string }[] = [
  { value: 'en', label: 'EN' },
  { value: 'fr', label: 'FR' },
  { value: 'pt-br', label: 'PT-BR' },
];

function getGenerateButtonLabel(form: StudioFormState): string {
  if (form.workflowMode === 'baseline') {
    const langs = form.baselineLanguages.map((l) => l.toUpperCase()).join(', ');
    const isMulti = form.baselineLanguages.length > 1;
    const base =
      form.baselineStrategy === 'master_cv'
        ? isMulti
          ? 'Master CVs'
          : 'Master CV'
        : isMulti
          ? 'Generalist Resumes'
          : 'Generalist Resume';
    return langs ? `Generate ${base} (${langs})` : `Generate ${base}`;
  }
  if (form.networkingHandout) {
    return 'Generate Networking Handout';
  }
  if (form.includeResume && form.includeCoverLetter) {
    return 'Generate Resume + Cover Letter';
  }
  if (form.includeCoverLetter) {
    return 'Generate Cover Letter';
  }
  return 'Generate Resume';
}

export function JobConfigSidebar({
  form,
  isBusy,
  isProcessingAttachments,
  className = '',
  onChange,
  earlierResume,
  startingResumes,
  attachments,
  links,
  onImportError,
  clearedBy,
  onClear,
  onUndoClear,
  documentsLeft = 0,
  onContinue,
  onRunFullPipeline,
}: JobConfigSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attaching = attachments.items.some((item) => item.phase === 'attaching');
  const readingLink = isReadingLink(links);
  const foundLinks = useMemo(
    () => linkRows(form.jobDescription, links.states),
    [form.jobDescription, links.states],
  );

  const selectedBaseline = BASELINE_STRATEGIES.find(
    (s) => s.value === form.baselineStrategy,
  );
  const isBaseline = form.workflowMode === 'baseline';
  const networking = isNetworkingMode(form);
  const contextOptional = isContextOptional(form);
  // The event has a field of its own only while a handout is written.
  const hasInputs =
    attachments.items.length > 0 ||
    hasJobDetails(networking ? form : { ...form, eventName: '' });
  const missingFields = getMissingRequiredFields(form, {
    contextAttached: hasContextAttachments(form, attachments.items),
  });
  // Unread screenshots may still fill Job Title / Company / Country.
  const fieldsFromScreenshots =
    !isBaseline && missingFields.length > 0 && screenshotsMayFillFields(attachments.items);
  const offersEntries = canKeepEntries(form);
  const canGenerate =
    !isBusy &&
    (missingFields.length === 0 || fieldsFromScreenshots) &&
    !attaching &&
    !readingLink &&
    !isProcessingAttachments &&
    // Whether the entries stay is only known, and shown, once the last resume is read.
    !(offersEntries && earlierResume.status === 'loading');
  const continues = documentsLeft > 0;
  const generate = continues && onContinue ? onContinue : onRunFullPipeline;
  const generateLabel = continues
    ? `Continue (${documentsLeft} left)`
    : getGenerateButtonLabel(form);
  const unreadHint = unreadLinksHint(foundLinks);
  const countryLabel = getCountryLabel(form);
  const jdInput = useTextHistory<HTMLTextAreaElement>({
    value: form.jobDescription,
    onChange: (jobDescription) => onChange({ jobDescription }),
    onSubmit: () => {
      if (canGenerate) {
        generate();
      }
    },
  });
  const resumeLocked = form.includeResume && !form.includeCoverLetter;
  const coverLetterLocked = form.includeCoverLetter && !form.includeResume;

  const handleToggleBaselineLanguage = (lang: LanguageCode) => {
    const isSelected = form.baselineLanguages.includes(lang);
    if (isSelected && form.baselineLanguages.length <= 1) {
      return;
    }
    const next = isSelected
      ? form.baselineLanguages.filter((item) => item !== lang)
      : ALL_BASELINE_LANGUAGES.filter(
          (item) => item === lang || form.baselineLanguages.includes(item),
        );
    onChange({ baselineLanguages: next });
  };

  const handleToggleOutput = (target: 'resume' | 'cover_letter') => {
    if (target === 'resume') {
      if (form.includeResume && !form.includeCoverLetter) {
        return;
      }
      const nextResume = !form.includeResume;
      onChange({
        includeResume: nextResume,
        networkingHandout: nextResume ? form.networkingHandout : false,
      });
      return;
    }
    if (form.includeCoverLetter && !form.includeResume) {
      return;
    }
    onChange({ includeCoverLetter: !form.includeCoverLetter });
  };

  const reportErrors = (errors: string[]) => {
    if (errors.length > 0) {
      onImportError?.(errors.join(' '));
    }
  };

  /** Attach files now; they are read when Generate is clicked. */
  const attachFiles = (incoming: File[], extraErrors: string[] = []) => {
    reportErrors([...extraErrors, ...attachments.addFiles(incoming)]);
  };

  const handleJdFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = '';
    attachFiles(selectedFiles);
  };

  /**
   * Attach pasted/dropped content: real files directly; file paths are read
   * through the desktop app, or (in a plain browser tab) image paths are left
   * for the sidecar to read. Returns whether the payload was handled as
   * attachments (so the caller can preventDefault).
   */
  const routeTransfer = (files: File[], paths: string[]): boolean => {
    if (files.length > 0) {
      attachFiles(files);
      return true;
    }
    if (paths.length === 0) {
      return false;
    }
    if (canReadLocalPaths()) {
      reportErrors(attachments.addPaths(paths));
      return true;
    }
    const imagePaths = extractLocalImagePathsFromText(paths.join('\n'));
    if (imagePaths.length > 0) {
      attachments.addSidecarImagePaths(imagePaths);
      return true;
    }
    return false;
  };

  const handleJdPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const { files, paths } = getTransferAttachments(event.clipboardData);
    if (routeTransfer(files, paths)) {
      event.preventDefault();
    } else if (canReadLocalPaths() && isOpaquePaste(event.clipboardData)) {
      // A screenshot or copied file the webview cannot see (Linux).
      event.preventDefault();
      void readDesktopClipboard().then((result) => attachFiles(result.files, result.errors));
    }
  };

  useFileDropTarget(
    'studio',
    isBaseline
      ? { hint: 'Switch to Job Application to attach job postings or brochures.' }
      : isBusy
        ? { hint: 'Wait for the current generation to finish.' }
        : {
            hint: 'Job postings, brochures and company pages are added to the job context.',
            onDrop: ({ files, paths, text }) => {
              if (!routeTransfer(files, paths) && text) {
                onChange({ jobDescription: appendContextBlock(form.jobDescription, text) });
              }
            },
          },
  );

  // Next to the first field, where it is seen without scrolling.
  const clearDetails = (
    <ClearInputs
      hasInputs={hasInputs}
      clearedBy={clearedBy}
      what={`${networking ? 'event' : 'job'} details and attachments`}
      doneNote="Cleared after publishing."
      disabled={isBusy || isProcessingAttachments || attaching || readingLink}
      onClear={onClear}
      onUndo={onUndoClear}
    />
  );

  return (
    <section
      aria-label="Document settings"
      className={`relative min-h-0 w-full shrink-0 flex-col bg-surface-panel lg:w-[340px] lg:border-r lg:border-border-subtle xl:w-[370px] ${className}`}
    >
      <div className="relative flex-1 space-y-4 overflow-y-auto p-4">
        <div className="space-y-1.5">
          <span
            id="workflow-label"
            className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
          >
            Workflow
          </span>
          <div
            role="group"
            aria-labelledby="workflow-label"
            className="grid grid-cols-2 gap-1.5 rounded-lg bg-surface-elevated p-1">
            <button
              type="button"
              disabled={isBusy}
              aria-pressed={!isBaseline}
              onClick={() => onChange({ workflowMode: 'application' })}
              className={`inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                !isBaseline
                  ? 'bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                  : 'text-text-muted enabled:hover:text-text-primary'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" />
              Job Application
            </button>
            <button
              type="button"
              disabled={isBusy}
              aria-pressed={isBaseline}
              onClick={() => onChange({ workflowMode: 'baseline' })}
              className={`inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                isBaseline
                  ? 'bg-surface-panel text-text-primary shadow-sm ring-1 ring-border-subtle'
                  : 'text-text-muted enabled:hover:text-text-primary'
              }`}
            >
              <FileStack className="h-3.5 w-3.5" />
              Baseline CVs
            </button>
          </div>
        </div>

        {isBaseline ? (
          <>
            <div className="space-y-1.5">
              <span
                id="baseline-strategy-label"
                className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
              >
                Baseline Document
              </span>
              <SelectMenu<BaselineStrategyType>
                id="baseline-strategy-select"
                ariaLabelledBy="baseline-strategy-label"
                variant="toolbar"
                className="h-9 w-full"
                value={form.baselineStrategy}
                disabled={isBusy}
                onChange={(baselineStrategy) => onChange({ baselineStrategy })}
                options={BASELINE_STRATEGIES}
              />
              {selectedBaseline && (
                <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
                  {selectedBaseline.hint}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Target Languages
              </span>
              <div
                role="group"
                aria-label="Target languages"
                className="grid grid-cols-3 gap-2"
              >
                {LANGUAGES.map((lang) => {
                  const selected = form.baselineLanguages.includes(lang.value);
                  const locked = selected && form.baselineLanguages.length <= 1;
                  return (
                    <button
                      key={lang.value}
                      type="button"
                      disabled={isBusy}
                      aria-pressed={selected}
                      title={
                        locked
                          ? 'At least one target language must remain selected'
                          : undefined
                      }
                      onClick={() => handleToggleBaselineLanguage(lang.value)}
                      className={`inline-flex select-none items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                        locked ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        selected
                          ? 'border-accent bg-accent text-white shadow-sm'
                          : 'border-border-subtle bg-surface-elevated text-text-secondary enabled:hover:border-accent/50 enabled:hover:text-text-primary'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {offersEntries && (
              <KeepEntriesChoice
                earlier={earlierResume}
                languages={form.baselineLanguages}
                keep={keepsEntries(form, earlierResume.resume)}
                disabled={isBusy}
                onChange={(keepEntries) => onChange({ keepEntries })}
              />
            )}
          </>
        ) : (
          <>
            <div className="space-y-2">
              <span className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Output Documents
              </span>
              {!networking && (
                <div
                  role="group"
                  aria-label="Output documents"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={form.includeResume}
                    title={
                      resumeLocked
                        ? 'At least one output document must remain selected'
                        : undefined
                    }
                    onClick={() => handleToggleOutput('resume')}
                    className={`inline-flex select-none items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                      resumeLocked ? 'cursor-default' : 'cursor-pointer'
                    } ${
                      form.includeResume
                        ? 'border-accent bg-accent text-white shadow-sm'
                        : 'border-border-subtle bg-surface-elevated text-text-secondary enabled:hover:border-accent/50 enabled:hover:text-text-primary'
                    }`}
                  >
                    {form.includeResume && <Check className="h-3.5 w-3.5" />}
                    Resume
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={form.includeCoverLetter}
                    title={
                      coverLetterLocked
                        ? 'At least one output document must remain selected'
                        : undefined
                    }
                    onClick={() => handleToggleOutput('cover_letter')}
                    className={`inline-flex select-none items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${
                      coverLetterLocked ? 'cursor-default' : 'cursor-pointer'
                    } ${
                      form.includeCoverLetter
                        ? 'border-accent bg-accent text-white shadow-sm'
                        : 'border-border-subtle bg-surface-elevated text-text-secondary enabled:hover:border-accent/50 enabled:hover:text-text-primary'
                    }`}
                  >
                    {form.includeCoverLetter && <Check className="h-3.5 w-3.5" />}
                    Cover Letter
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={isBusy}
                aria-pressed={form.networkingHandout}
                onClick={() =>
                  onChange(
                    form.networkingHandout
                      ? { networkingHandout: false, includeResume: true }
                      : {
                          networkingHandout: true,
                          includeResume: true,
                          includeCoverLetter: false,
                        },
                  )
                }
                className={`flex w-full cursor-pointer select-none items-center justify-between rounded-lg border px-3 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                  form.networkingHandout
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-border-subtle bg-surface-elevated text-text-secondary enabled:hover:text-text-primary'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  Networking Handout (In-Person)
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    form.networkingHandout
                      ? 'bg-accent text-white'
                      : 'bg-surface-panel text-text-muted'
                  }`}
                >
                  {form.networkingHandout ? 'On' : 'Off'}
                </span>
              </button>
              {networking && (
                <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
                  1-page in-person resume only • turn off for Targeted Resume /
                  Cover Letter
                </p>
              )}
            </div>

            <div
              data-testid="application-fields-grid"
              className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2"
            >
              {networking && (
                <div className="space-y-1 sm:col-span-2">
                  <div className="flex flex-wrap items-center">
                    <span
                      id="event-name-input-label"
                      className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
                    >
                      Event / Occasion (Optional)
                    </span>
                    {clearDetails}
                  </div>
                  <input
                    id="event-name-input"
                    aria-labelledby="event-name-input-label"
                    type="text"
                    disabled={isBusy}
                    value={form.eventName}
                    maxLength={MAX_JOB_TEXT_CHARS}
                    onChange={(e) => onChange({ eventName: e.target.value })}
                    placeholder="e.g. Forum CentraleSupélec 2026"
                    className="w-full cursor-text rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              )}

              {!networking && (
                <div className="space-y-1 sm:col-span-2">
                  <div className="flex flex-wrap items-center">
                    <span
                      id="role-input-label"
                      className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
                    >
                      Job Title <span className="text-accent">*</span>
                    </span>
                    {clearDetails}
                  </div>
                  <input
                    id="role-input"
                    aria-labelledby="role-input-label"
                    type="text"
                    required
                    disabled={isBusy}
                    value={form.role}
                    maxLength={MAX_JOB_TEXT_CHARS}
                    onChange={(e) => onChange({ role: e.target.value })}
                    placeholder="e.g. Embedded Linux Engineer"
                    className="w-full cursor-text rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              )}

              <div className="flex flex-col justify-end space-y-1">
                <span
                  id="company-input-label"
                  className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
                >
                  Company <span className="text-accent">*</span>
                </span>
                <input
                  id="company-input"
                  aria-labelledby="company-input-label"
                  type="text"
                  required
                  disabled={isBusy}
                  value={form.company}
                  maxLength={MAX_JOB_TEXT_CHARS}
                  onChange={(e) => onChange({ company: e.target.value })}
                  placeholder="e.g. Stripe or Thales"
                  className="w-full cursor-text rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div className="flex flex-col justify-end space-y-1">
                <span
                  aria-hidden="true"
                  className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
                >
                  {countryLabel} <span className="text-accent">*</span>
                </span>
                <CountrySelect
                  label={countryLabel}
                  value={form.country}
                  disabled={isBusy}
                  onChange={(code) => onChange({ country: countryName(code) })}
                  className="h-[30px] w-full bg-surface-elevated!"
                />
              </div>

              {networking && (
                <div className="space-y-1 sm:col-span-2">
                  <span
                    id="role-input-label"
                    className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
                  >
                    Target Role Focus (Optional)
                  </span>
                  <input
                    id="role-input"
                    aria-labelledby="role-input-label"
                    type="text"
                    disabled={isBusy}
                    value={form.role}
                    maxLength={MAX_JOB_TEXT_CHARS}
                    onChange={(e) => onChange({ role: e.target.value })}
                    placeholder="Leave blank to look for open roles on the web"
                    className="w-full cursor-text rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <span
                id="jd-textarea-label"
                className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
              >
                {contextOptional ? (
                  'Context, Links & Notes (Optional)'
                ) : (
                  <>
                    Job Description &amp; Context{' '}
                    <span className="text-accent">*</span>
                  </>
                )}
              </span>
              <textarea
                id="jd-textarea"
                aria-labelledby="jd-textarea-label"
                rows={8}
                disabled={isBusy}
                {...jdInput}
                onPaste={handleJdPaste}
                placeholder={
                  networking
                    ? 'Optional: notes, and links to the career page or the event. Paste screenshots with Ctrl+V or drop brochures here.'
                    : 'Paste the job posting or notes. Paste screenshots with Ctrl+V or drop PDFs and files here.'
                }
                className="min-h-[140px] w-full cursor-text resize-y rounded-lg border border-border-subtle bg-surface-elevated p-2.5 font-sans text-xs leading-relaxed text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
              <PastedLinks
                found={foundLinks}
                links={links}
                field={jdInput.ref}
                disabled={isBusy || isProcessingAttachments}
                needsPosting={!networking}
              />
              <AttachmentChips
                label="Attachments"
                processingLabel="Extracting…"
                items={attachments.items.filter(({ link }) => !link).map(toAttachmentChip)}
                onRemove={attachments.remove}
                onRetry={attachments.retry}
              />
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleJdFileUpload}
                  className="hidden"
                  aria-label="Attach job description files, PDFs, or screenshots"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-panel px-2.5 py-1 text-[11px] font-medium text-text-secondary transition enabled:hover:border-accent enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach Image / PDF / Notes
                </button>
                <span className="cursor-text select-text text-[10px] text-text-muted">
                  PNG, JPEG, WebP, PDF, TXT, MD, code
                </span>
              </div>
            </div>
            {canStartFrom(form) && (
              <StartFromChoice
                resumes={startingResumes}
                chosen={form.startFrom}
                disabled={isBusy}
                onChange={(startFrom) => onChange({ startFrom })}
              />
            )}
          </>
        )}
      </div>

      <div className="space-y-2 border-t border-border-subtle bg-surface-panel p-4">
        {!isBusy && missingFields.length > 0 && (
          <p
            data-testid="missing-fields-hint"
            className="cursor-text select-text text-[11px] leading-snug text-text-muted"
          >
            {fieldsFromScreenshots
              ? `${missingFields.join(', ')} will be read from the attached screenshots when you generate, if they show it.`
              : `Fill in the required fields: ${missingFields.join(', ')}.`}
          </p>
        )}
        {!isBusy && (attaching || readingLink || isProcessingAttachments) && (
          <p
            data-testid="imports-pending-hint"
            className="cursor-text select-text text-[11px] leading-snug text-text-muted"
          >
            {attaching
              ? 'Waiting for attachments to finish attaching…'
              : readingLink
                ? READING_A_LINK
                : 'Reading attachments…'}
          </p>
        )}
        {!isBusy && !isBaseline && unreadHint && (
          <p
            data-testid="unread-links-hint"
            className="cursor-text select-text text-[11px] leading-snug text-text-muted"
          >
            {unreadHint}
          </p>
        )}
        {/* What is under way is stopped where its progress is shown. */}
        <button
          type="button"
          disabled={!canGenerate}
          onClick={generate}
          title={isBusy ? undefined : `${generateLabel} (${submitShortcutLabel()})`}
          className="flex w-full cursor-pointer select-none items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors enabled:hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
        >
          {isBusy ? (
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
          )}
          {isBusy ? 'Working…' : generateLabel}
        </button>
        {!isBusy && continues && (
          <p className="cursor-text select-text text-[11px] leading-snug text-text-muted">
            What is already written is kept.{' '}
            <button
              type="button"
              disabled={!canGenerate}
              onClick={onRunFullPipeline}
              className="cursor-pointer rounded font-semibold text-accent underline underline-offset-2 hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Start over
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
