import type {
  DocumentMode,
  DocumentType,
  GeminiTier,
  GenerateRequest,
  LLMProvider,
  LanguageCode,
  RequestedStrategyType,
} from '../api/types';
import { mergeClarificationsIntoJd } from './clarification';
import {
  ALL_BASELINE_LANGUAGES,
  type StudioFormState,
  extractUrlsFromText,
  isNetworkingMode,
} from './formValidation';
import { type WorkspaceSlotKey, baselineSlotKey } from './workspaceState';

export interface ExecutionOverride {
  provider?: LLMProvider;
  geminiTier?: GeminiTier;
}

export type RetryExecutor = (override: ExecutionOverride) => void;

export interface ExtractedImageContext {
  job_description: string;
  role: string;
  company: string;
  country: string;
  content_type?: string;
}

export interface BuildGenerateRequestOptions {
  overrideMode?: DocumentMode;
  overrideStrategy?: RequestedStrategyType;
  overrideBaselineLang?: LanguageCode;
  clarificationBlock?: string;
  execOverride?: ExecutionOverride;
}

export const INITIAL_FORM: StudioFormState = {
  workflowMode: 'application',
  includeResume: true,
  includeCoverLetter: false,
  networkingHandout: false,
  baselineStrategy: 'generalist_online_resume',
  baselineLanguages: [...ALL_BASELINE_LANGUAGES],
  role: '',
  company: '',
  country: '',
  eventName: '',
  jobDescription: '',
};

const CONTENT_TAG_MAP: Record<string, string> = {
  company_info: '[Company Info]',
  recruiter_message: '[Recruiter Message]',
  event_notes: '[Event / Fair Notes]',
};

export function deriveDocumentMode(form: StudioFormState): DocumentMode {
  if (form.workflowMode === 'baseline' || form.networkingHandout) {
    return 'resume';
  }
  if (form.includeResume && form.includeCoverLetter) {
    return 'both';
  }
  return form.includeCoverLetter ? 'cover_letter' : 'resume';
}

export function resolveTargetSlotsForForm(
  form: StudioFormState,
  documentMode?: DocumentMode,
): WorkspaceSlotKey[] {
  if (form.workflowMode === 'baseline') {
    return form.baselineLanguages.map(baselineSlotKey);
  }
  const mode = documentMode ?? deriveDocumentMode(form);
  if (mode === 'both') {
    return ['resume', 'cover_letter'];
  }
  return [mode === 'cover_letter' ? 'cover_letter' : 'resume'];
}

export function buildGenerateRequest(
  form: StudioFormState,
  defaultProvider: LLMProvider,
  options: BuildGenerateRequestOptions = {},
): GenerateRequest {
  const {
    overrideMode,
    overrideStrategy,
    overrideBaselineLang,
    clarificationBlock = '',
    execOverride,
  } = options;
  const activeProvider = execOverride?.provider ?? defaultProvider;
  const freeTierPatch =
    activeProvider === 'gemini' && execOverride?.geminiTier === 'free'
      ? { gemini_tier: 'free' as const }
      : {};

  if (form.workflowMode === 'baseline') {
    const targetLangs = overrideBaselineLang
      ? [overrideBaselineLang]
      : form.baselineLanguages;
    return {
      document_type: 'resume',
      document_mode: 'resume',
      language: targetLangs[0] ?? 'en',
      languages: targetLangs,
      strategy: overrideStrategy ?? form.baselineStrategy,
      role: null,
      company: 'none',
      country: 'france',
      job_description: '',
      provider: activeProvider,
      ...freeTierPatch,
    };
  }

  const networking = isNetworkingMode(form);
  const mode: DocumentMode = overrideMode ?? deriveDocumentMode(form);
  const primaryType: DocumentType =
    mode === 'cover_letter' ? 'cover_letter' : 'resume';
  // Send the tier explicitly so job-posting boilerplate (e.g. "career fair")
  // never flips a standard application into a networking handout.
  const requestedStrategy: RequestedStrategyType =
    overrideStrategy ?? (networking ? 'networking_resume' : 'targeted_resume');

  const parsedEventUrls = networking
    ? extractUrlsFromText(form.jobDescription)
    : [];
  const cleanedEventName = networking ? form.eventName.trim() : '';

  return {
    document_type: primaryType,
    document_mode: mode,
    language: 'auto',
    strategy: requestedStrategy,
    role: form.role.trim() || null,
    company: form.company.trim() || 'unknown-company',
    country: form.country.trim() || 'unknown-country',
    job_description: mergeClarificationsIntoJd(
      form.jobDescription,
      clarificationBlock,
    ),
    ...(cleanedEventName ? { event_name: cleanedEventName } : {}),
    ...(parsedEventUrls.length > 0 ? { event_urls: parsedEventUrls } : {}),
    provider: activeProvider,
    ...freeTierPatch,
  };
}

/** Append an imported block to the context, separated by a blank line. */
export function appendContextBlock(existing: string, block: string): string {
  const trimmed = existing.trim();
  return trimmed ? `${trimmed}\n\n${block}` : block;
}

export function mergeExtractedContextIntoForm(
  prev: StudioFormState,
  extracted: ExtractedImageContext,
): StudioFormState {
  const tag = extracted.content_type
    ? CONTENT_TAG_MAP[extracted.content_type]
    : undefined;
  const block = tag
    ? `${tag}\n${extracted.job_description}`
    : extracted.job_description;

  return {
    ...prev,
    jobDescription: appendContextBlock(prev.jobDescription, block),
    role: prev.role.trim() ? prev.role : extracted.role,
    company: prev.company.trim() ? prev.company : extracted.company,
    country: prev.country.trim() ? prev.country : extracted.country,
  };
}
