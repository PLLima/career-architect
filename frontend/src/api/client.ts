import type {
  Application,
  ApplicationDetails,
  ApplicationModelRequest,
  EnglishDraft,
  EnglishInput,
  EnglishRequest,
  NewApplication,
  PostingInput,
  Stage,
  StatusInput,
} from './applicationTypes';
import type {
  CopiedPage,
  CopiedPageResult,
  Digest,
  DigestRoutine,
  DigestSearches,
  DigestSettings,
  DigestSources,
  FoundJob,
  FoundJobDetails,
  JobDecision,
  ListCheck,
  LookEvent,
  MissingJobDetails,
} from './digestTypes';
import type {
  GitHubProfileReadme,
  GitHubRepositoriesResponse,
  GitHubRepositoryBrief,
  GitHubStatusResponse,
  PublishProfileReadmeResponse,
  RepositoryPatch,
  RepositorySuggestion,
  UpdateRepositoryResponse,
} from './githubTypes';
import type { LinkedInPostDraft, LinkedInTextDraft, LinkedInTextSection, PostSection } from './linkedinTypes';
import type {
  ArchivedDocumentsResponse,
  DeleteArchivedDocumentResponse,
  DeployPortfolioResponse,
  DocumentArchiveCollection,
  EmbeddedItemDeleteResponse,
  EmbeddedItemMutationResponse,
  IntakeCommitRequest,
  IntakeCommitResponse,
  IntakeDraftRequest,
  IntakeDraftResponse,
  MediaAssetsResponse,
  MediaDeleteResponse,
  MediaSyncResponse,
  MediaUploadRequest,
  Overview,
  ProfessionalCoreUpdateRequest,
  ProfessionalProfileResponse,
  ProfilePhotoUploadResponse,
  ProfileLocale,
  ProfileSectionName,
  SignatureUploadResponse,
  SimilarEntriesResponse,
} from './profileTypes';
import type {
  ClarificationCheckRequest,
  ClarificationCheckResponse,
  CompileLatexRequest,
  CompileResponse,
  EarlierResume,
  ExportLocalPdfRequest,
  ExportLocalPdfResponse,
  LocalSaveResponse,
  MediaSaveRequest,
  SaveArchivedDocumentsRequest,
  ExtractFileRequest,
  ExtractFileResponse,
  ExtractJdImageRequest,
  ExtractJdImageResponse,
  FixLatexRequest,
  GeminiTier,
  GenerateLatexRequest,
  GenerateRequest,
  HealthResponse,
  ReadLinkResponse,
  LatexGenerationResponse,
  LLMProvider,
  ResolveStrategyRequest,
  SaveDocumentRequest,
  SaveDocumentResponse,
  StartingResume,
  StrategyResolution,
  StreamEvent,
} from './types';

import { trackWork } from '../utils/runningWork';

export const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:8000';

export class ApiError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Options for creating or updating a Career Database entry. */
export interface SectionMutationOptions {
  /** Shown projects to hide when this one would exceed the website's cap. */
  hideOnWebsite?: string[];
  signal?: AbortSignal;
}

function sectionMutationQuery(options: SectionMutationOptions): string {
  const params = new URLSearchParams();
  for (const id of options.hideOnWebsite ?? []) {
    params.append('hide_on_website', id);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

const applicationPath = (id: string): string => `/api/applications/${encodeURIComponent(id)}`;
const foundJobPath = (id: string): string => `/api/digest/jobs/${encodeURIComponent(id)}`;
const digestSourcePath = (key: string): string =>
  `/api/digest/sources/${encodeURIComponent(key)}`;

function formatValidationDetail(detail: unknown): string | null {
  if (typeof detail === 'string') {
    return detail;
  }
  if (
    detail &&
    typeof detail === 'object' &&
    typeof (detail as { message?: unknown }).message === 'string'
  ) {
    return (detail as { message: string }).message;
  }
  if (!Array.isArray(detail)) {
    return detail !== undefined ? JSON.stringify(detail) : null;
  }
  const parts = detail
    .map((item) => {
      if (!item || typeof item !== 'object') {
        return String(item);
      }
      const record = item as { loc?: unknown; msg?: unknown; type?: unknown };
      const msg = typeof record.msg === 'string' ? record.msg : JSON.stringify(item);
      // What people typed is explained in full words, which name the field themselves.
      const loc =
        Array.isArray(record.loc) && record.type !== 'entered_value' ? record.loc.join('.') : '';
      return loc ? `${loc}: ${msg}` : msg;
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' | ') : null;
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    const rawText = await response.text().catch(() => '');
    if (rawText.trim()) {
      try {
        const errBody = JSON.parse(rawText) as { detail?: unknown };
        const formatted = formatValidationDetail(errBody.detail);
        if (formatted) {
          detail = formatted;
        }
      } catch {
        detail = rawText;
      }
    }
    const maybeStaleBackend =
      (response.status === 404 &&
        (response.url.includes('/api/jd/extract-image') ||
          response.url.includes('/api/pipeline/latex/stream'))) ||
      (response.status === 422 && detail.includes('body.strategy'));
    if (maybeStaleBackend) {
      detail = `${detail} (Restart Career Architect to finish its update.)`;
    }
    throw new ApiError(detail, response.status);
  }
  return (await response.json()) as T;
}

/**
 * Parse complete SSE event frames from an incremental text buffer.
 * Returns parsed events plus any trailing incomplete frame fragment.
 */
export function extractSseFrames<E = StreamEvent>(buffer: string): {
  events: E[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() ?? '';
  const events: E[] = [];

  for (const block of blocks) {
    if (!block.trim()) {
      continue;
    }
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trim());
      }
    }

    if (dataLines.length === 0) {
      continue;
    }

    const parsedData: unknown = JSON.parse(dataLines.join('\n'));
    events.push({ event: eventName, data: parsedData } as E);
  }

  return { events, remainder };
}

export class StudioApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string = DEFAULT_API_BASE_URL) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private performFetch(path: string, init: RequestInit): Promise<Response> {
    return trackWork(init.method ?? 'GET', path, () => this.sendRequest(path, init));
  }

  private async sendRequest(path: string, init: RequestInit): Promise<Response> {
    const method = init.method ?? 'GET';
    const startedAt = Date.now();
    try {
      return await fetch(`${this.baseUrl}${path}`, init);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      const rawMessage = err instanceof Error ? err.message : String(err);
      throw new ApiError(
        'Career Architect’s background service did not answer. It may have restarted or timed out: ' +
          `check System Diagnostics, then try again. (${method} ${path} after ${elapsedSec}s: ${rawMessage})`,
        0,
      );
    }
  }

  private streamSsePost<E = StreamEvent>(
    path: string,
    payload: unknown,
    onEvent: (event: E) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    return trackWork('POST', path, () => this.readSsePost(path, payload, onEvent, signal));
  }

  private async readSsePost<E>(
    path: string,
    payload: unknown,
    onEvent: (event: E) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await this.sendRequest(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      await parseJsonResponse<never>(response);
    }

    if (!response.body) {
      const fullText = await response.text();
      const { events } = extractSseFrames<E>(`${fullText}\n\n`);
      for (const evt of events) {
        onEvent(evt);
      }
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const parsed = extractSseFrames<E>(buffer);
        buffer = parsed.remainder;
        for (const evt of parsed.events) {
          onEvent(evt);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        const trailing = extractSseFrames<E>(`${buffer}\n\n`);
        for (const evt of trailing.events) {
          onEvent(evt);
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  public getArtifactPdfUrl(artifactId: string, download = false): string {
    const suffix = download ? '?download=true' : '';
    return `${this.baseUrl}/api/artifacts/${encodeURIComponent(artifactId)}/pdf${suffix}`;
  }

  public getArchivedDocumentPreviewUrl(
    collection: DocumentArchiveCollection,
    docId: string,
  ): string {
    return `${this.baseUrl}/api/profile/documents/${collection}/${encodeURIComponent(docId)}/preview.png`;
  }

  public getArchivedDocumentPageUrl(
    collection: DocumentArchiveCollection,
    docId: string,
    page: number,
    dpi: number,
  ): string {
    return `${this.baseUrl}/api/profile/documents/${collection}/${encodeURIComponent(docId)}/pages/${page}.png?dpi=${dpi}`;
  }

  public async fetchArchivedDocumentPageCount(
    collection: DocumentArchiveCollection,
    docId: string,
    signal?: AbortSignal,
  ): Promise<number> {
    const response = await this.performFetch(
      `/api/profile/documents/${collection}/${encodeURIComponent(docId)}/pages`,
      { signal },
    );
    return (await parseJsonResponse<{ page_count: number }>(response)).page_count;
  }

  public getArchivedDocumentPdfUrl(
    collection: DocumentArchiveCollection,
    docId: string,
    download = false,
  ): string {
    const suffix = download ? '?download=true' : '';
    return `${this.baseUrl}/api/profile/documents/${collection}/${encodeURIComponent(docId)}/pdf${suffix}`;
  }

  /** Opens the published PDF, or the local copy of a document that is not published. */
  public getArchivedDocumentOpenUrl(
    collection: DocumentArchiveCollection,
    docId: string,
  ): string {
    return `${this.baseUrl}/api/profile/documents/${collection}/${encodeURIComponent(docId)}/open`;
  }

  /** Copies saved documents into a folder picked in the desktop app; never replaces a file. */
  public async saveArchivedDocumentsToFolder(
    payload: SaveArchivedDocumentsRequest,
  ): Promise<LocalSaveResponse> {
    const response = await this.performFetch('/api/profile/documents/save-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonResponse<LocalSaveResponse>(response);
  }

  /** Copies managed media into a folder picked in the desktop app; never replaces a file. */
  public async saveMediaToFolder(payload: MediaSaveRequest): Promise<LocalSaveResponse> {
    const response = await this.performFetch('/api/media/save-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonResponse<LocalSaveResponse>(response);
  }

  public async exportArtifactsToFolder(
    payload: ExportLocalPdfRequest,
    signal?: AbortSignal,
  ): Promise<ExportLocalPdfResponse> {
    const response = await this.performFetch('/api/artifacts/export-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<ExportLocalPdfResponse>(response);
  }

  public async fetchHealth(
    signal?: AbortSignal,
    probe = true,
  ): Promise<HealthResponse> {
    const query = probe ? '?probe=true' : '';
    const response = await this.performFetch(`/api/health${query}`, {
      method: 'GET',
      signal,
    });
    return parseJsonResponse<HealthResponse>(response);
  }

  public async resolveStrategy(
    payload: ResolveStrategyRequest,
    signal?: AbortSignal,
  ): Promise<StrategyResolution> {
    const response = await this.performFetch('/api/strategy/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<StrategyResolution>(response);
  }

  /** Has the next document about a company look it up again, instead of using what is kept. */
  public async lookUpCompanyAgain(company: string): Promise<void> {
    await this.postJson('/api/companies/look-up-again', { company });
  }

  public async checkClarifications(
    payload: ClarificationCheckRequest,
    signal?: AbortSignal,
  ): Promise<ClarificationCheckResponse> {
    try {
      const response = await this.performFetch('/api/pipeline/clarify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });
      if (response.status === 404) {
        return { questions: [] };
      }
      return await parseJsonResponse<ClarificationCheckResponse>(response);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      return { questions: [] };
    }
  }

  public async extractJdFromImages(
    payload: ExtractJdImageRequest,
    signal?: AbortSignal,
  ): Promise<ExtractJdImageResponse> {
    const response = await this.performFetch('/api/jd/extract-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<ExtractJdImageResponse>(response);
  }

  public async extractTextFromFile(
    payload: ExtractFileRequest,
    signal?: AbortSignal,
  ): Promise<ExtractFileResponse> {
    const response = await this.performFetch('/api/jd/extract-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<ExtractFileResponse>(response);
  }

  /** Reads the page of one link. Nothing asks for it without a click on **Read This Link**. */
  public async readLink(url: string, signal?: AbortSignal): Promise<ReadLinkResponse> {
    return this.postJson('/api/links/read', { url }, signal);
  }

  public async generateLatex(
    payload: GenerateLatexRequest,
    signal?: AbortSignal,
  ): Promise<LatexGenerationResponse> {
    const response = await this.performFetch('/api/pipeline/latex', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<LatexGenerationResponse>(response);
  }

  public async streamGenerateLatex(
    payload: GenerateLatexRequest,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    try {
      await this.streamSsePost(
        '/api/pipeline/latex/stream',
        payload,
        onEvent,
        signal,
      );
    } catch (err) {
      // Graceful fallback when connected to an older FastAPI instance that only
      // exposes synchronous POST /api/pipeline/latex (prevents opaque 404 Not Found).
      if (err instanceof ApiError && err.status === 404) {
        const result = await this.generateLatex(payload, signal);
        onEvent({
          event: 'latex',
          data: {
            document_type: payload.document_type,
            language: payload.language,
            latex_code: result.latex_code,
          },
        });
        if (result.compile_result) {
          onEvent({
            event: 'compiled',
            data: {
              ...result.compile_result,
              document_type: payload.document_type,
              language: payload.language,
            },
          });
        }
        onEvent({
          event: 'done',
          data: {
            success: result.compile_result?.success ?? true,
            document_types: [payload.document_type],
            languages: [payload.language],
          },
        });
        return;
      }
      throw err;
    }
  }

  public async compileLatex(
    payload: CompileLatexRequest,
    signal?: AbortSignal,
  ): Promise<CompileResponse> {
    const response = await this.performFetch('/api/latex/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<CompileResponse>(response);
  }

  public async fixLatex(
    payload: FixLatexRequest,
    signal?: AbortSignal,
  ): Promise<LatexGenerationResponse> {
    const response = await this.performFetch('/api/latex/fix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<LatexGenerationResponse>(response);
  }

  public async saveDocument(
    payload: SaveDocumentRequest,
    signal?: AbortSignal,
  ): Promise<SaveDocumentResponse> {
    const response = await this.performFetch('/api/documents/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<SaveDocumentResponse>(response);
  }

  public async streamPipeline(
    payload: GenerateRequest,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.streamSsePost('/api/pipeline/stream', payload, onEvent, signal);
  }

  public async fetchProfile(
    signal?: AbortSignal,
  ): Promise<ProfessionalProfileResponse> {
    const response = await this.performFetch('/api/profile', { signal });
    return parseJsonResponse<ProfessionalProfileResponse>(response);
  }

  public async fetchEarlierResume(signal?: AbortSignal): Promise<EarlierResume> {
    const response = await this.performFetch('/api/profile/earlier-resume', { signal });
    return parseJsonResponse<EarlierResume>(response);
  }

  /** The earlier resumes that one for this position can start from, the best first. */
  public async fetchStartingResumes(
    { role, company, country }: { role: string; company: string; country: string },
    signal?: AbortSignal,
  ): Promise<{ resumes: StartingResume[] }> {
    const position = { role, company, ...(country ? { country } : {}) };
    return this.postJson('/api/pipeline/starting-resumes', position, signal);
  }

  public async updateProfileCore(
    payload: ProfessionalCoreUpdateRequest,
    signal?: AbortSignal,
  ): Promise<ProfessionalProfileResponse> {
    const response = await this.performFetch('/api/profile/core', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<ProfessionalProfileResponse>(response);
  }

  public async createProfileSectionItem(
    section: ProfileSectionName,
    payload: Record<string, unknown>,
    options: SectionMutationOptions = {},
  ): Promise<EmbeddedItemMutationResponse> {
    const response = await this.performFetch(
      `/api/profile/sections/${section}${sectionMutationQuery(options)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: options.signal,
      },
    );
    return parseJsonResponse<EmbeddedItemMutationResponse>(response);
  }

  public async updateProfileSectionItem(
    section: ProfileSectionName,
    itemId: string,
    payload: Record<string, unknown>,
    options: SectionMutationOptions = {},
  ): Promise<EmbeddedItemMutationResponse> {
    const response = await this.performFetch(
      `/api/profile/sections/${section}/${encodeURIComponent(itemId)}${sectionMutationQuery(options)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: options.signal,
      },
    );
    return parseJsonResponse<EmbeddedItemMutationResponse>(response);
  }

  /**
   * Stored entries identical or similar to `payload` (best first), so the user
   * can update one instead of adding a duplicate. `excludeId` skips the entry
   * being edited.
   */
  public async findSimilarEntries(
    section: ProfileSectionName,
    payload: Record<string, unknown>,
    options: { excludeId?: string; signal?: AbortSignal } = {},
  ): Promise<SimilarEntriesResponse> {
    const query = options.excludeId
      ? `?exclude_id=${encodeURIComponent(options.excludeId)}`
      : '';
    const response = await this.performFetch(
      `/api/profile/sections/${section}/similar${query}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: options.signal,
      },
    );
    return parseJsonResponse<SimilarEntriesResponse>(response);
  }

  public async deleteProfileSectionItem(
    section: ProfileSectionName,
    itemId: string,
    signal?: AbortSignal,
  ): Promise<EmbeddedItemDeleteResponse> {
    const response = await this.performFetch(
      `/api/profile/sections/${section}/${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
        signal,
      },
    );
    return parseJsonResponse<EmbeddedItemDeleteResponse>(response);
  }

  public async fetchArchivedDocuments(
    signal?: AbortSignal,
  ): Promise<ArchivedDocumentsResponse> {
    const response = await this.performFetch('/api/profile/documents', { signal });
    return parseJsonResponse<ArchivedDocumentsResponse>(response);
  }

  public async deleteArchivedDocument(
    collection: DocumentArchiveCollection,
    docId: string,
    signal?: AbortSignal,
  ): Promise<DeleteArchivedDocumentResponse> {
    const response = await this.performFetch(
      `/api/profile/documents/${collection}/${encodeURIComponent(docId)}`,
      {
        method: 'DELETE',
        signal,
      },
    );
    return parseJsonResponse<DeleteArchivedDocumentResponse>(response);
  }

  public async deployPortfolio(
    signal?: AbortSignal,
  ): Promise<DeployPortfolioResponse> {
    const response = await this.performFetch('/api/profile/deploy-portfolio', {
      method: 'POST',
      signal,
    });
    return parseJsonResponse<DeployPortfolioResponse>(response);
  }

  public async fetchMediaAssets(
    signal?: AbortSignal,
  ): Promise<MediaAssetsResponse> {
    const response = await this.performFetch('/api/media/assets', { signal });
    return parseJsonResponse<MediaAssetsResponse>(response);
  }

  public getLocalMediaUrl(
    filename: string,
    asPng = false,
    cacheKey = 0,
    download = false,
  ): string {
    const params = new URLSearchParams();
    if (asPng) {
      params.set('as_png', 'true');
    }
    if (download) {
      params.set('download', 'true');
    }
    if (cacheKey > 0) {
      params.set('v', String(cacheKey));
    }
    const qs = params.toString();
    return `${this.baseUrl}/api/media/local/${encodeURIComponent(filename)}${qs ? `?${qs}` : ''}`;
  }

  public async uploadProfilePhoto(
    payload: MediaUploadRequest,
    signal?: AbortSignal,
  ): Promise<ProfilePhotoUploadResponse> {
    const response = await this.performFetch('/api/media/profile-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<ProfilePhotoUploadResponse>(response);
  }

  public async uploadSignature(
    payload: MediaUploadRequest,
    signal?: AbortSignal,
  ): Promise<SignatureUploadResponse> {
    const response = await this.performFetch('/api/media/signature', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<SignatureUploadResponse>(response);
  }

  public async syncMediaAssets(
    signal?: AbortSignal,
  ): Promise<MediaSyncResponse> {
    const response = await this.performFetch('/api/media/sync', {
      method: 'POST',
      signal,
    });
    return parseJsonResponse<MediaSyncResponse>(response);
  }

  public async deleteMediaAsset(
    filename: string,
    signal?: AbortSignal,
  ): Promise<MediaDeleteResponse> {
    const response = await this.performFetch(
      `/api/media/assets/${encodeURIComponent(filename)}`,
      { method: 'DELETE', signal },
    );
    return parseJsonResponse<MediaDeleteResponse>(response);
  }

  public async fetchGitHubStatus(signal?: AbortSignal): Promise<GitHubStatusResponse> {
    const response = await this.performFetch('/api/github/status', { signal });
    return parseJsonResponse<GitHubStatusResponse>(response);
  }

  /** The user's public repositories, each linked to the project that holds it. */
  public async fetchGitHubRepositories(
    signal?: AbortSignal,
  ): Promise<GitHubRepositoriesResponse> {
    const response = await this.performFetch('/api/github/repos', { signal });
    return parseJsonResponse<GitHubRepositoriesResponse>(response);
  }

  /** A repository's metadata and README as Markdown for the Career Intake. */
  public async fetchGitHubRepositoryBrief(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<GitHubRepositoryBrief> {
    const response = await this.performFetch(
      `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/brief`,
      { signal },
    );
    return parseJsonResponse<GitHubRepositoryBrief>(response);
  }

  public async fetchGitHubProfileReadme(signal?: AbortSignal): Promise<GitHubProfileReadme> {
    const response = await this.performFetch('/api/github/profile-readme', { signal });
    return parseJsonResponse<GitHubProfileReadme>(response);
  }

  /** Commit `content` as the GitHub profile README. */
  public async publishGitHubProfileReadme(
    content: string,
    signal?: AbortSignal,
  ): Promise<PublishProfileReadmeResponse> {
    const response = await this.performFetch('/api/github/profile-readme', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal,
    });
    return parseJsonResponse<PublishProfileReadmeResponse>(response);
  }

  /** Apply the chosen changes to a repository's public details. */
  public async updateGitHubRepository(
    owner: string,
    repo: string,
    patch: RepositoryPatch,
    signal?: AbortSignal,
  ): Promise<UpdateRepositoryResponse> {
    const response = await this.performFetch(
      `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
        signal,
      },
    );
    return parseJsonResponse<UpdateRepositoryResponse>(response);
  }

  /** Suggest a better name, description, topics and website; nothing is changed. */
  public async suggestGitHubRepository(
    owner: string,
    repo: string,
    model: { provider?: LLMProvider; gemini_tier?: GeminiTier },
    signal?: AbortSignal,
  ): Promise<RepositorySuggestion> {
    const response = await this.performFetch(
      `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/suggestions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(model),
        signal,
      },
    );
    return parseJsonResponse<RepositorySuggestion>(response);
  }

  /**
   * Write the headline and about, a project or an award for LinkedIn, in every language
   * at once; nothing is saved.
   */
  public draftLinkedInText(
    payload: {
      section: LinkedInTextSection;
      item_id?: string;
      provider?: LLMProvider;
      gemini_tier?: GeminiTier;
    },
    signal?: AbortSignal,
  ): Promise<LinkedInTextDraft> {
    return this.postJson('/api/linkedin/texts', payload, signal);
  }

  /** Write an announcement post about one entry in each language; nothing is posted. */
  public draftLinkedInPost(
    payload: {
      section: PostSection;
      item_id: string;
      locales: ProfileLocale[];
      notes: string;
      provider?: LLMProvider;
      gemini_tier?: GeminiTier;
    },
    signal?: AbortSignal,
  ): Promise<LinkedInPostDraft> {
    return this.postJson('/api/linkedin/posts', payload, signal);
  }

  public async fetchApplications(signal?: AbortSignal): Promise<Application[]> {
    const response = await this.performFetch('/api/applications', { signal });
    return (await parseJsonResponse<{ applications: Application[] }>(response)).applications;
  }

  /** Adds a position that has no documents yet. */
  public async addApplication(application: NewApplication): Promise<Application> {
    return this.sendJson('POST', '/api/applications', application);
  }

  public async updateApplication(id: string, details: ApplicationDetails): Promise<Application> {
    return this.sendJson('PUT', applicationPath(id), details);
  }

  public async updateApplicationPosting(id: string, posting: PostingInput): Promise<Application> {
    return this.sendJson('PUT', `${applicationPath(id)}/posting`, posting);
  }

  /** Takes the next step of an application. */
  public async addApplicationStatus(id: string, step: StatusInput): Promise<Application> {
    return this.sendJson('POST', `${applicationPath(id)}/status`, step);
  }

  /** Changes the order of the stages that are expected; an empty list is the usual one. */
  public async updateStageOrder(id: string, stages: Stage[]): Promise<Application> {
    return this.sendJson('PUT', `${applicationPath(id)}/stages`, { stages });
  }

  /** Takes back the last step. */
  public async undoApplicationStatus(id: string): Promise<Application> {
    const response = await this.performFetch(`${applicationPath(id)}/status`, {
      method: 'DELETE',
    });
    return parseJsonResponse<Application>(response);
  }

  /** Has a model write what is not in English yet. Nothing is stored. */
  public async draftApplicationEnglish(
    id: string,
    model: EnglishRequest,
    signal?: AbortSignal,
  ): Promise<EnglishDraft> {
    return this.postJson(`${applicationPath(id)}/suggestions`, model, signal);
  }

  /** Compares the posting with the Career Database and stores the result, unless stopped. */
  public async checkApplicationMatch(
    id: string,
    model: ApplicationModelRequest,
    signal?: AbortSignal,
  ): Promise<Application> {
    return this.postJson(`${applicationPath(id)}/match`, model, signal);
  }

  /** Stores English texts next to the original ones. */
  public async putApplicationInEnglish(id: string, english: EnglishInput): Promise<Application> {
    return this.sendJson('PUT', `${applicationPath(id)}/english`, english);
  }

  /** Deletes an application with its posting; the documents stay. */
  public async deleteApplication(id: string): Promise<void> {
    const response = await this.performFetch(applicationPath(id), { method: 'DELETE' });
    await parseJsonResponse(response);
  }

  /** The few numbers of the Main Menu that are not in the profile. */
  public async fetchOverview(signal?: AbortSignal): Promise<Overview> {
    const response = await this.performFetch('/api/overview', { signal });
    return parseJsonResponse<Overview>(response);
  }

  /** The Job Digest as it is now. Nothing is asked of any site. */
  public async fetchDigest(signal?: AbortSignal): Promise<Digest> {
    const response = await this.performFetch('/api/digest', { signal });
    return parseJsonResponse<Digest>(response);
  }

  /** Looks for new jobs, or goes on with a look that was not finished. */
  public async streamJobLook(
    goesOn: boolean,
    onEvent: (event: LookEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.streamSsePost('/api/digest/look', { goes_on: goesOn }, onEvent, signal);
  }

  public async updateDigestSettings(settings: DigestSettings): Promise<Digest> {
    return this.sendJson('PUT', '/api/digest/settings', settings);
  }

  /** Has the app look by itself or not, and read every list or only those that fit. */
  public async updateDigestRoutine(routine: DigestRoutine): Promise<Digest> {
    return this.sendJson('PUT', '/api/digest/routine', routine);
  }

  /** What can be chosen inside a country, by English names. */
  public async fetchRegions(country: string, signal?: AbortSignal): Promise<string[]> {
    const response = await this.performFetch(
      `/api/digest/regions?country=${encodeURIComponent(country)}`,
      { signal },
    );
    return (await parseJsonResponse<{ regions: string[] }>(response)).regions;
  }

  /** Every list of jobs that a look can read, with what the last one found there. */
  public async fetchDigestSources(signal?: AbortSignal): Promise<DigestSources> {
    const response = await this.performFetch('/api/digest/sources', { signal });
    return parseJsonResponse<DigestSources>(response);
  }

  /** Has the next look read these lists, or leave them out. */
  public async switchDigestSources(
    keys: readonly string[],
    isOn: boolean,
  ): Promise<DigestSources> {
    return this.sendJson('PUT', '/api/digest/sources', { keys, is_on: isOn });
  }

  /** Reads the list at an address once, without keeping anything. */
  public async checkNewList(url: string, signal?: AbortSignal): Promise<ListCheck> {
    return this.postJson('/api/digest/sources/check', { url }, signal);
  }

  /** Reads a list again that could not be read, and keeps how that went. */
  public async checkDigestSource(key: string, signal?: AbortSignal): Promise<ListCheck> {
    return this.postJson(`${digestSourcePath(key)}/check`, {}, signal);
  }

  /** Reads the list at an address, and keeps it when it is one. */
  public async addDigestSource(
    { url, name }: { url: string; name: string },
    signal?: AbortSignal,
  ): Promise<DigestSources> {
    return this.postJson('/api/digest/sources', name ? { url, name } : { url }, signal);
  }

  /** Forgets a list that somebody added. */
  public async removeDigestSource(key: string): Promise<DigestSources> {
    const response = await this.performFetch(digestSourcePath(key), { method: 'DELETE' });
    return parseJsonResponse<DigestSources>(response);
  }

  /** The sites that a person opens, with searches for what they look for. */
  public async fetchDigestSearches(signal?: AbortSignal): Promise<DigestSearches> {
    const response = await this.performFetch('/api/digest/searches', { signal });
    return parseJsonResponse<DigestSearches>(response);
  }

  /** Finds the jobs in a page that somebody copied in their browser. */
  public async readCopiedPage(page: CopiedPage): Promise<CopiedPageResult> {
    return this.postJson('/api/digest/copied-page', page);
  }

  /** A found job with its text and what its number is made of. */
  public async fetchFoundJob(id: string, signal?: AbortSignal): Promise<FoundJobDetails> {
    const response = await this.performFetch(foundJobPath(id), { signal });
    return parseJsonResponse<FoundJobDetails>(response);
  }

  /** Opens the page of one job, because somebody asked for its text. */
  public async readFoundJob(id: string, signal?: AbortSignal): Promise<FoundJobDetails> {
    return this.postJson(`${foundJobPath(id)}/text`, {}, signal);
  }

  public async decideOnJob(id: string, decision: JobDecision): Promise<FoundJob> {
    return this.sendJson('PUT', `${foundJobPath(id)}/decision`, { decision });
  }

  /** The application of a found job: a new one, or the open one for the same position. */
  public async addFoundJobToApplications(
    id: string,
    missing: MissingJobDetails = {},
  ): Promise<Application> {
    return this.postJson(`${foundJobPath(id)}/application`, missing);
  }

  private async postJson<T>(path: string, payload: unknown, signal?: AbortSignal): Promise<T> {
    return this.sendJson('POST', path, payload, signal);
  }

  private async sendJson<T>(
    method: 'POST' | 'PUT',
    path: string,
    payload: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await this.performFetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<T>(response);
  }

  public async draftCareerIntake(
    payload: IntakeDraftRequest,
    signal?: AbortSignal,
  ): Promise<IntakeDraftResponse> {
    const response = await this.performFetch('/api/intake/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<IntakeDraftResponse>(response);
  }

  public async commitCareerIntake(
    payload: IntakeCommitRequest,
    signal?: AbortSignal,
  ): Promise<IntakeCommitResponse> {
    const response = await this.performFetch('/api/intake/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonResponse<IntakeCommitResponse>(response);
  }
}

export const studioApi = new StudioApiClient();
