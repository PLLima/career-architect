"""
Pydantic v2 request and response schemas for the FastAPI Document Studio API.
"""

from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, Field, model_validator

from src.api.application_schemas import ApplicationContext, RecordedApplication
from src.api.entered_values import checked
from src.utils.countries import check_job_country, country_name

DocumentType = Literal["resume", "cover_letter"]
DocumentMode = Literal["resume", "cover_letter", "both"]
LLMProviderType = Literal["gemini", "ollama"]
GeminiTierType = Literal["paid", "free"]
ComponentHealthStatus = Literal["ok", "degraded", "error", "unconfigured"]
StrategyType = Literal[
    "targeted_resume",
    "networking_resume",
    "master_cv",
    "generalist_online_resume",
]
RequestedStrategyType = Literal[
    "auto",
    "targeted_resume",
    "networking_resume",
    "master_cv",
    "generalist_online_resume",
]
CulturalStandardType = Literal["anglo_saxon", "continental"]
ResolvedLanguageCode = Literal["en", "fr", "pt-br"]
CompanyType = Literal[
    "startup",
    "scaleup",
    "midsize",
    "multinational",
    "quant_ib",
    "consulting",
    "research_lab",
    "public_institution",
    "local_corporate",
    "unknown",
]
ProfilePhotoType = Literal["ProfilePhoto.jpg", "ProfilePhoto_light.jpg"]


# The names in the form of a position or an event, and its country: one of the list for new
# documents, and as it was written for those that exist.
JobText = Annotated[str, Field(max_length=200)]
JobCountry = Annotated[str, Field(max_length=100), checked(check_job_country)]
# The ID of a record, as the lists of saved ones give it.
SavedId = Annotated[str, Field(max_length=64, pattern=r"^[\w-]+$")]
WrittenCountry = Annotated[str, Field(max_length=100), AfterValidator(country_name)]


class StrategyResolutionSchema(BaseModel):
    """Web-grounded resolution of resume strategy tier, language, and cultural standard."""

    strategy: StrategyType
    cultural_standard: CulturalStandardType
    resolved_language: ResolvedLanguageCode = "en"
    company_type: CompanyType = "unknown"
    origin_country: str = ""
    rationale: str
    company_summary: str = ""
    engineering_focus: str = ""
    sources: list[str] = Field(default_factory=list)
    corpus_precedent: str = ""
    # The day (YYYY-MM-DD) of the kept facts about the company, or "" when none are kept.
    researched_on: str = Field(default="", max_length=10)


class ResolveStrategyRequest(BaseModel):
    """Input payload for resolving company strategy and cultural standard via web research."""

    company: JobText = "unknown-company"
    role: JobText = ""
    country: JobCountry = "unknown-country"
    language: str = Field(default="auto", min_length=2, max_length=16)
    job_description: str = ""
    event_name: JobText = ""
    event_urls: list[str] = Field(default_factory=list, max_length=5)
    strategy: RequestedStrategyType = "auto"
    # Whose documents show what worked before.
    professional_id: str | None = None
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None


class DiagnosticSchema(BaseModel):
    """Single parsed pdflatex error or warning for editor line markers."""

    message: str
    line: int | None = None
    severity: str = "error"


class ComponentHealthSchema(BaseModel):
    """Live or configuration health status of an individual backend dependency."""

    id: str
    name: str
    status: ComponentHealthStatus
    detail: str
    required: bool = True


class HealthResponse(BaseModel):
    """Runtime readiness snapshot for the desktop client."""

    status: Literal["ok"] = "ok"
    probed: bool = False
    active_provider: LLMProviderType = "ollama"
    gemini_configured: bool = False
    gemini_free_configured: bool = False
    gemini_model: str = "gemini-helium"
    gemini_free_model: str = "gemini-3.5-flash-lite"
    ollama_model: str = "qwen3.5:4b"
    ollama_coder_model: str = "qwen2.5-coder:7b"
    ollama_num_threads: int = 6
    tesseract_available: bool = False
    reasoner_model: str
    coder_model: str
    reasoner_think: bool
    coder_think: bool
    ollama_num_ctx: int
    pdflatex_available: bool
    cloudinary_configured: bool
    github_deploy_configured: bool = False
    components: list[ComponentHealthSchema] = Field(default_factory=list)


class FinishedDocument(BaseModel):
    """A document that a run had planned, or written, when it ended early."""

    document_type: DocumentType = "resume"
    language: ResolvedLanguageCode
    blueprint: str = ""
    entry_ids: list[Annotated[str, Field(max_length=64)]] = Field(
        default_factory=list, max_length=100
    )
    # Its whole text is written, and not only its blueprint.
    is_written: bool = False

    @model_validator(mode="after")
    def _has_something_finished(self) -> Self:
        if not self.is_written and not self.blueprint.strip():
            raise ValueError("A document that is not written yet needs its blueprint.")
        return self


class FinishedWork(BaseModel):
    """What a run finished before it ended early, so that the next one goes on from there."""

    strategy_resolution: StrategyResolutionSchema | None = None
    documents: list[FinishedDocument] = Field(default_factory=list, max_length=4)


class GenerateRequest(BaseModel):
    """Input payload for full pipeline execution or Stage 1 blueprint generation."""

    document_type: DocumentType = "resume"
    document_mode: DocumentMode | None = None
    language: str = Field(default="auto", min_length=2, max_length=16)
    languages: list[str] | None = None
    strategy: RequestedStrategyType = "auto"
    role: JobText | None = None
    company: JobText = "unknown-company"
    country: JobCountry = "unknown-country"
    profile_photo: ProfilePhotoType | None = None
    job_description: str = ""
    event_name: JobText = ""
    event_urls: list[str] = Field(default_factory=list, max_length=5)
    professional_id: str | None = None
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None
    # Shows the entries of the last saved Generalist Online Resume instead of choosing again.
    keep_entries: bool = False
    # Shows the entries of this saved resume for another position instead of choosing them.
    start_from_resume: SavedId | None = None
    finished: FinishedWork | None = None

    @model_validator(mode="after")
    def _keeps_entries_of_a_generalist_resume(self) -> Self:
        if self.keep_entries and self.strategy != "generalist_online_resume":
            raise ValueError("Only a Generalist Online Resume can keep its entries.")
        return self

    @model_validator(mode="after")
    def _starts_a_resume_for_a_position(self) -> Self:
        writes_resume = (self.document_mode or self.document_type) != "cover_letter"
        if self.start_from_resume and not (writes_resume and self.strategy == "targeted_resume"):
            raise ValueError("Only a resume for a position can start from an earlier one.")
        return self


class BlueprintResponse(BaseModel):
    """Output of Stage 1 (Reasoner) suitable for optional editing before Stage 2."""

    professional_id: str | None = None
    blueprint: str
    resolved_role: str
    job_description_used: str
    language: str
    strategy: StrategyType
    document_type: DocumentType
    strategy_resolution: StrategyResolutionSchema | None = None
    # The `_id` of each entry shown, sent back when the document is saved.
    entry_ids: list[str] = Field(default_factory=list)


class CompileLatexRequest(BaseModel):
    """Input payload for compiling raw or user-edited LaTeX locally."""

    latex_code: str = Field(..., min_length=1)
    document_type: DocumentType = "resume"
    language: str = Field(default="en", min_length=2, max_length=16)
    strategy: StrategyType = "targeted_resume"
    role: str = "role"
    company: str = "unknown-company"
    country: WrittenCountry = "unknown-country"


class CompileResponse(BaseModel):
    """Structured outcome of local pdflatex compilation."""

    artifact_id: str | None = None
    success: bool
    pdf_path: str
    tex_path: str
    sanitized_latex: str
    log_output: str
    diagnostics: list[DiagnosticSchema]
    page_count: int | None = None
    page_overflow: bool = False
    max_pages: int | None = None
    auto_repair_attempts: int = 0
    # What a page that was too long does without now, as one sentence for the user.
    left_out: str = ""


class GenerateLatexRequest(BaseModel):
    """Input payload for Stage 2 LaTeX generation from an approved blueprint."""

    # Whose name and contact data the page shows; without it, the only profile's.
    professional_id: str | None = None
    blueprint: str = Field(..., min_length=1)
    document_type: DocumentType = "resume"
    language: str = Field(default="en", min_length=2, max_length=16)
    strategy: StrategyType = "targeted_resume"
    role: str = "role"
    company: str = "unknown-company"
    country: WrittenCountry = "unknown-country"
    profile_photo: ProfilePhotoType | None = None
    cultural_standard: CulturalStandardType | None = None
    compile_pdf: bool = True
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None


class FixLatexRequest(BaseModel):
    """Input payload for repairing LaTeX compile errors or page overflows via AI."""

    latex_code: str = Field(..., min_length=1)
    error_feedback: str = Field(..., min_length=1)
    document_type: DocumentType = "resume"
    language: str = Field(default="en", min_length=2, max_length=16)
    strategy: StrategyType = "targeted_resume"
    role: str = "role"
    company: str = "unknown-company"
    country: WrittenCountry = "unknown-country"
    profile_photo: ProfilePhotoType | None = None
    cultural_standard: CulturalStandardType | None = None
    page_count: int | None = None
    compile_pdf: bool = True
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None


class LatexGenerationResponse(BaseModel):
    """Response carrying generated/repaired LaTeX and optional compilation metadata."""

    latex_code: str
    compile_result: CompileResponse | None = None


class SaveDocumentRequest(BaseModel):
    """Input payload for persisting an approved PDF to Cloudinary and MongoDB."""

    professional_id: str | None = None
    document_type: DocumentType = "resume"
    language: str = Field(default="en", min_length=2, max_length=16)
    strategy: StrategyType = "targeted_resume"
    role: str = "role"
    company: str = "unknown-company"
    country: WrittenCountry = "unknown-country"
    blueprint: str = ""
    # The `_id` of each entry shown; empty when the blueprint was edited by hand.
    entry_ids: list[Annotated[str, Field(max_length=64)]] = Field(
        default_factory=list, max_length=100
    )
    latex_code: str = Field(..., min_length=1)
    artifact_id: str = Field(..., min_length=1)
    upload_to_cloudinary: bool = True
    trigger_portfolio_deploy: bool = True
    # What the application of this document remembers; a baseline CV has none.
    application: ApplicationContext = Field(default_factory=ApplicationContext)


class SaveDocumentResponse(BaseModel):
    """Persistence confirmation returned after saving a finalized document."""

    record_id: str
    pdf_url: str
    uploaded_to_cloudinary: bool
    portfolio_deploy_triggered: bool = False
    # Why the website shows the earlier document, if its update did not start.
    portfolio_deploy_problem: str = ""
    application: RecordedApplication | None = None
    # Why the document was saved without its application, if it was.
    application_problem: str = ""


class ExtractJdImageRequest(BaseModel):
    """Base64 screenshots and/or validated local image paths for hybrid vision/OCR extraction."""

    images: list[str] = Field(default_factory=list, max_length=5)
    local_paths: list[str] = Field(default_factory=list, max_length=5)
    provider: LLMProviderType | None = None
    gemini_tier: GeminiTierType | None = None


class ExtractJdImageResponse(BaseModel):
    """Transcribed application context and optional detected posting fields."""

    job_description: str
    role: str = ""
    company: str = ""
    country: str = ""
    content_type: str = "job_posting"


class ExtractFileRequest(BaseModel):
    """Base64-encoded PDF, Markdown/text, or source-code file for text extraction."""

    filename: str = Field(..., min_length=1, max_length=255)
    content_base64: str = Field(..., min_length=1)


class ExtractFileResponse(BaseModel):
    """Extracted plain UTF-8 text returned from an uploaded PDF or text document."""

    filename: str
    text: str
    char_count: int


class ClarificationQuestionSchema(BaseModel):
    """Single optional pre-generation clarification prompt for the candidate."""

    id: str
    label: str
    question: str
    placeholder: str = ""
    suggested_default: str = ""
    # Which earlier answer that is; empty when it is none.
    suggestion_source: str = ""
    multiline: bool = False


class ClarificationCheckRequest(BaseModel):
    """Input payload for checking pre-generation application context gaps."""

    document_type: DocumentType = "resume"
    document_mode: DocumentMode | None = None
    strategy: RequestedStrategyType = "targeted_resume"
    role: str | None = None
    company: str = ""
    country: WrittenCountry = ""
    job_description: str = ""
    event_name: str = ""
    event_urls: list[str] = Field(default_factory=list, max_length=5)
    professional_id: str | None = None


class ClarificationCheckResponse(BaseModel):
    """List of optional clarification questions detected ahead of Stage 1."""

    questions: list[ClarificationQuestionSchema] = Field(default_factory=list)


class ExportLocalPdfRequest(BaseModel):
    """Request payload for copying one or more compiled PDF artifacts into a local folder."""

    artifact_ids: list[str] = Field(..., min_length=1, max_length=20)
    destination_dir: str = Field(..., min_length=1, max_length=1024)


class ExportLocalPdfResponse(BaseModel):
    """Result summary after exporting compiled PDF artifacts to a local folder."""

    destination_dir: str
    saved_files: list[str] = Field(default_factory=list)
    count: int
