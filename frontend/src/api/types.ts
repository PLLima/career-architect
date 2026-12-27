export type DocumentType = 'resume' | 'cover_letter';
export type DocumentMode = 'resume' | 'cover_letter' | 'both';
export type LLMProvider = 'gemini' | 'ollama';
export type GeminiTier = 'paid' | 'free';
export type ComponentHealthStatus = 'ok' | 'degraded' | 'error' | 'unconfigured';

export interface ComponentHealth {
  id: string;
  name: string;
  status: ComponentHealthStatus;
  detail: string;
  required: boolean;
}

export type StrategyType =
  | 'targeted_resume'
  | 'networking_resume'
  | 'master_cv'
  | 'generalist_online_resume';

export type RequestedStrategyType = 'auto' | StrategyType;
export type CulturalStandard = 'anglo_saxon' | 'continental';
export type LanguageCode = 'en' | 'fr' | 'pt-br';
export type RequestedLanguageCode = 'auto' | LanguageCode;
export type CompanyType =
  | 'startup'
  | 'scaleup'
  | 'midsize'
  | 'multinational'
  | 'quant_ib'
  | 'consulting'
  | 'research_lab'
  | 'public_institution'
  | 'local_corporate'
  | 'unknown';
export type ProfilePhotoType = 'ProfilePhoto.jpg' | 'ProfilePhoto_light.jpg';

export interface LatexDiagnostic {
  message: string;
  line: number | null;
  severity: 'error' | 'warning' | string;
}

export interface HealthResponse {
  status: 'ok';
  probed?: boolean;
  active_provider?: LLMProvider;
  gemini_configured?: boolean;
  gemini_free_configured?: boolean;
  gemini_model?: string;
  gemini_free_model?: string;
  ollama_model?: string;
  ollama_coder_model?: string;
  ollama_num_threads?: number;
  tesseract_available?: boolean;
  reasoner_model: string;
  coder_model: string;
  reasoner_think: boolean;
  coder_think: boolean;
  ollama_num_ctx: number;
  pdflatex_available: boolean;
  cloudinary_configured: boolean;
  github_deploy_configured: boolean;
  components?: ComponentHealth[];
}

export interface StrategyResolution {
  strategy: StrategyType;
  cultural_standard: CulturalStandard;
  resolved_language: LanguageCode;
  company_type: CompanyType;
  origin_country: string;
  rationale: string;
  company_summary: string;
  engineering_focus: string;
  sources: string[];
  corpus_precedent: string;
  /** The day the company was looked up, such as "2026-12-01", when what was found is kept. */
  researched_on?: string;
}

export interface ResolveStrategyRequest {
  company: string;
  role: string;
  country: string;
  job_description?: string;
  event_name?: string;
  event_urls?: string[];
  strategy?: RequestedStrategyType;
  language?: RequestedLanguageCode;
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
}

export interface GenerateRequest {
  document_type?: DocumentType;
  document_mode?: DocumentMode;
  language: RequestedLanguageCode;
  languages?: LanguageCode[];
  strategy: RequestedStrategyType;
  role?: string | null;
  company: string;
  country: string;
  profile_photo?: ProfilePhotoType | null;
  job_description: string;
  event_name?: string;
  event_urls?: string[];
  professional_id?: string | null;
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
  /** Keep the entries of the last resume saved (Generalist Online Resume only). */
  keep_entries?: boolean;
  /** The ID of an earlier resume for a position, whose entries this one shows. */
  start_from_resume?: string;
  finished?: FinishedWork;
}

/** What became of a saved resume, by what an employer did after reading it. */
export type ResumeOutcome =
  | 'offer'
  | 'interview'
  | 'assessment'
  | 'waiting_list'
  | 'rejected'
  | 'no_answer'
  | 'waiting'
  | 'withdrawn'
  | 'canceled'
  | 'not_sent'
  | 'unknown';

/** An earlier resume for a position, that a new one can start from. */
export interface StartingResume {
  id: string;
  role: string;
  company: string;
  language: string;
  saved_at: string;
  outcome: ResumeOutcome;
  /** How many of its entries were deleted since. */
  removed: number;
}

/** What a run left when it ended early, so that the next one goes on from there. */
export interface FinishedWork {
  strategy_resolution: StrategyResolution | null;
  documents: Array<{
    document_type: DocumentType;
    language: LanguageCode;
    blueprint: string;
    entry_ids: string[];
    /** Its whole text is written, and not only its blueprint. */
    is_written: boolean;
  }>;
}

/** What the next Generalist Online Resume can keep of the last one saved. */
export interface EarlierResume {
  saved_at: string;
  /** Its entries that are still stored; empty when there is nothing to keep. */
  entries: Array<{ section: string; title: string }>;
  /** Titles of its entries deleted since. */
  removed: string[];
  /** Entries stored since. */
  added: Array<{ section: string; title: string }>;
  /** The languages it was saved in with a summary. */
  summary_languages: string[];
  /** False when the Career Database no longer says what its summary says. */
  summary_kept: boolean;
}

export interface BlueprintResponse {
  professional_id: string | null;
  blueprint: string;
  resolved_role: string;
  job_description_used: string;
  language: LanguageCode;
  strategy: StrategyType;
  document_type: DocumentType;
  strategy_resolution?: StrategyResolution | null;
  /** The entries the blueprint shows, for the saved resume to remember. */
  entry_ids?: string[];
}

export interface CompileLatexRequest {
  latex_code: string;
  document_type: DocumentType;
  language: LanguageCode;
  strategy: StrategyType;
  role: string;
  company: string;
  country: string;
}

export interface CompileResponse {
  artifact_id: string | null;
  success: boolean;
  pdf_path: string;
  tex_path: string;
  sanitized_latex: string;
  log_output: string;
  diagnostics: LatexDiagnostic[];
  page_count: number | null;
  page_overflow: boolean;
  max_pages?: number | null;
  auto_repair_attempts?: number;
  /** What a resume that was too long does without now, as a sentence to show. */
  left_out?: string;
}

export interface GenerateLatexRequest {
  professional_id?: string | null;
  blueprint: string;
  document_type: DocumentType;
  language: LanguageCode;
  strategy: StrategyType;
  role: string;
  company: string;
  country: string;
  profile_photo?: ProfilePhotoType | null;
  cultural_standard?: CulturalStandard | null;
  compile_pdf: boolean;
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
}

export interface FixLatexRequest {
  latex_code: string;
  error_feedback: string;
  document_type: DocumentType;
  language: LanguageCode;
  strategy: StrategyType;
  role: string;
  company: string;
  country: string;
  profile_photo?: ProfilePhotoType | null;
  cultural_standard?: CulturalStandard | null;
  page_count: number | null;
  compile_pdf: boolean;
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
}

export interface LatexGenerationResponse {
  latex_code: string;
  compile_result: CompileResponse | null;
}

export interface ApplicationContext {
  /** The application the document was written for, or "" to find it by the position. */
  application_id: string;
  /** The text of the job posting, or the notes about the event. */
  description: string;
  event_name: string;
  company_research: string;
  answers: { question: string; answer: string }[];
}

export interface RecordedApplication {
  id: string;
  is_new: boolean;
  /** False when the application keeps the document that was sent. */
  is_linked: boolean;
}

export interface SaveDocumentRequest {
  professional_id?: string | null;
  document_type: DocumentType;
  language: LanguageCode;
  strategy: StrategyType;
  role: string;
  company: string;
  country: string;
  blueprint: string;
  latex_code: string;
  artifact_id: string;
  entry_ids?: string[];
  upload_to_cloudinary: boolean;
  trigger_portfolio_deploy: boolean;
  /** What is known about the position, for its application. */
  application?: ApplicationContext;
}

export interface SaveDocumentResponse {
  record_id: string;
  pdf_url: string;
  uploaded_to_cloudinary: boolean;
  portfolio_deploy_triggered: boolean;
  /** Why the website update did not start, although it should have. */
  portfolio_deploy_problem?: string;
  /** The application the document belongs to; a baseline CV has none. */
  application?: RecordedApplication | null;
  /** Why it could not be stored, although the document was. */
  application_problem?: string;
}

export interface ExtractJdImageRequest {
  images?: string[];
  local_paths?: string[];
  provider?: LLMProvider;
  gemini_tier?: GeminiTier;
}

export interface ExtractJdImageResponse {
  job_description: string;
  role: string;
  company: string;
  country: string;
  content_type?: string;
}

export interface ExtractFileRequest {
  filename: string;
  content_base64: string;
}

export interface ExtractFileResponse {
  filename: string;
  text: string;
  char_count: number;
}

/** What the page of a pasted link says. */
export interface ReadLinkResponse {
  /** As it was pasted. */
  url: string;
  title: string;
  /** The text between the marks that say where it came from (`utils/quotedPages.ts`). */
  quote: string;
  /** Whether the page goes on after it. */
  is_cut: boolean;
}

export interface ClarificationQuestion {
  id: string;
  label: string;
  question: string;
  placeholder: string;
  suggested_default: string;
  /** Which earlier answer is suggested, in a sentence to show; empty when it is none. */
  suggestion_source?: string;
  multiline: boolean;
}

export interface ClarificationCheckRequest {
  document_type?: DocumentType;
  document_mode?: DocumentMode;
  strategy: RequestedStrategyType;
  role?: string | null;
  company: string;
  country: string;
  job_description: string;
  event_name?: string;
  event_urls?: string[];
  professional_id?: string | null;
}

export interface ClarificationCheckResponse {
  questions: ClarificationQuestion[];
}

export interface ExportLocalPdfRequest {
  artifact_ids: string[];
  destination_dir: string;
}

export interface ExportLocalPdfResponse {
  destination_dir: string;
  saved_files: string[];
  count: number;
}

/** Where files went in a folder picked in the desktop app, and the names they got. */
export type LocalSaveResponse = ExportLocalPdfResponse;

export interface SaveArchivedDocumentsRequest {
  items: { collection: 'resumes' | 'coverLetters'; doc_id: string }[];
  destination_dir: string;
}

export interface MediaSaveRequest {
  filenames: string[];
  destination_dir: string;
}

export interface PipelineStatusEvent {
  stage: string;
  message: string;
  /** One sentence on what happens in this step. */
  detail?: string;
  /** Counted from 1; a repair stays in the step it corrects. */
  step?: number;
  step_count?: number;
  document_type?: DocumentType;
  language?: LanguageCode;
}

export interface StreamCompiledPayload extends CompileResponse {
  document_type?: DocumentType;
  language?: LanguageCode;
}

export type StreamEvent =
  | { event: 'status'; data: PipelineStatusEvent }
  | { event: 'strategy'; data: StrategyResolution }
  | { event: 'blueprint'; data: BlueprintResponse }
  | {
      event: 'latex';
      data: {
        document_type?: DocumentType;
        language?: LanguageCode;
        latex_code: string;
      };
    }
  | { event: 'compiled'; data: StreamCompiledPayload }
  | {
      event: 'done';
      data: {
        success: boolean;
        document_types?: DocumentType[];
        languages?: LanguageCode[];
      };
    }
  | { event: 'error'; data: { message: string } };
