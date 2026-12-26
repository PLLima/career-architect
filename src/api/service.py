"""
Application service orchestrating the Document Studio API endpoints and SSE stream.
"""

import logging
import os
import uuid
from collections.abc import Callable, Generator, Iterator, Sequence
from dataclasses import dataclass
from functools import cached_property, partial
from typing import Any

from src.agents.coder import CoderAgent
from src.agents.reasoner import ReasonerAgent
from src.api.blueprint_stage import (
    BlueprintJob,
    build_blueprint_context,
    build_blueprint_job,
    go_on_from,
    write_blueprint,
)
from src.api.company_lookup import (
    Position,
    look_up_company,
    recall_company,
    using_known_company,
)
from src.api.continued_run import documents_of_run, finished_document, known_strategy
from src.api.deterministic_pipeline import (
    should_use_deterministic_master_cv,
    stream_deterministic_master_cv,
)
from src.api.http_errors import describe_error
from src.api.latex_stage import (
    AutoRepairSpec,
    RepairPolicy,
    RepairTarget,
    Stage2RenderSpec,
    compile_with_auto_repair,
    generate_stage2_latex,
    stream_compile_with_auto_repair,
    stream_stage2_latex,
)
from src.api.pipeline_helpers import (
    NO_PROFILE_MESSAGE,
    NOTHING_TO_KEEP_MESSAGE,
    StageModels,
    StreamContext,
    StreamProgress,
    build_compile_response,
    build_exemplar_for_provider,
    build_health_response,
    build_job_description,
    build_stream_context,
    enrich_networking_context,
    format_verified_header_block,
    load_historical_corpus,
    load_requested_corpus,
    normalize_document_scope,
    persist_compiled_document,
    prepare_llm_candidate_data,
    resolve_photo_for_document,
    resolve_photo_for_standard,
    resolve_target_documents,
    resolve_target_languages,
    start_selection,
    to_strategy_schema,
)
from src.api.run_progress import (
    RunDocument,
    RunSteps,
    continuing,
    planning,
    reading_database,
    researching,
)
from src.api.schemas import (
    BlueprintResponse,
    CompileLatexRequest,
    CompileResponse,
    DocumentType,
    ExtractJdImageRequest,
    ExtractJdImageResponse,
    FixLatexRequest,
    GenerateLatexRequest,
    GenerateRequest,
    HealthResponse,
    LatexGenerationResponse,
    ResolveStrategyRequest,
    SaveDocumentRequest,
    SaveDocumentResponse,
    StrategyResolutionSchema,
)
from src.api.sse import format_sse_event, stream_with_keepalive
from src.config import Config, LLMProviderName
from src.db.client import DatabaseClient
from src.utils.cloudinary_client import CloudinaryClient
from src.utils.company_research import (
    BASELINE_STRATEGIES,
    CompanyResearchClient,
    StrategyResolution,
    format_strategy_context_block,
)
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.document_corpus import (
    CorpusQuery,
    calibrate_resolution_with_corpus,
)
from src.utils.gemini_research import GeminiCompanyResearcher
from src.utils.github_deploy import GitHubDeployClient
from src.utils.jd_image_extractor import JobDescriptionImageExtractor
from src.utils.latex_scaffold import sanitize_repaired_latex_body
from src.utils.pdf_compiler import CompileResult, PDFCompiler, resolve_max_pages
from src.utils.pii_shield import PIIShield

logger = logging.getLogger(__name__)


class ProfessionalNotFoundError(LookupError):
    """Raised when there is no career profile to work from."""

    def __init__(self) -> None:
        super().__init__(NO_PROFILE_MESSAGE)


class ArtifactNotFoundError(LookupError):
    """Raised when an unknown or missing compiled PDF artifact ID is requested."""


@dataclass(frozen=True)
class _StudioIntegrations:
    """Bundled external service clients injected into DocumentStudioService."""

    cloudinary: CloudinaryClient
    github_deploy: GitHubDeployClient
    company_research: CompanyResearchClient
    gemini_research: GeminiCompanyResearcher | None
    jd_image_extractor: JobDescriptionImageExtractor


class DocumentStudioService:
    """
    Coordinates MongoDB retrieval, two-stage LLM generation, LaTeX compilation,
    artifact tracking, and Cloudinary/MongoDB persistence for the FastAPI backend.
    """

    def __init__(
        self,
        *,
        db_factory: Callable[[], DatabaseClient] | None = None,
        reasoner_factory: Callable[[], ReasonerAgent] | None = None,
        coder_factory: Callable[[], CoderAgent] | None = None,
        compiler: PDFCompiler | None = None,
        cloudinary_client: CloudinaryClient | None = None,
        github_deploy_client: GitHubDeployClient | None = None,
        company_research_client: CompanyResearchClient | None = None,
        gemini_research_client: GeminiCompanyResearcher | None = None,
        jd_image_extractor: JobDescriptionImageExtractor | None = None,
    ):
        resolved_company_research = company_research_client or CompanyResearchClient()
        resolved_gemini_research = (
            gemini_research_client
            if gemini_research_client is not None
            else (
                GeminiCompanyResearcher(fallback_client=resolved_company_research)
                if company_research_client is None
                else None
            )
        )
        self._integrations = _StudioIntegrations(
            cloudinary=cloudinary_client or CloudinaryClient(),
            github_deploy=github_deploy_client or GitHubDeployClient(),
            company_research=resolved_company_research,
            gemini_research=resolved_gemini_research,
            jd_image_extractor=jd_image_extractor or JobDescriptionImageExtractor(),
        )
        self._db_factory = db_factory or (lambda: self._shared_db)
        self._reasoner_factory = reasoner_factory
        self._coder_factory = coder_factory
        self._compiler = compiler or PDFCompiler(
            asset_hydrator=self._hydrate_latex_assets
        )
        self._artifacts: dict[str, str] = {}

    def get_professional_snapshot(
        self, professional_id: str | None = None
    ) -> dict[str, Any] | None:
        """Best-effort read-only MongoDB fetch for lightweight pre-generation checks."""
        try:
            return self._db_factory().get_professional_data(
                professional_id=professional_id
            )
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.debug("Skipping DB professional snapshot lookup: %s", exc)
            return None

    def _hydrate_latex_assets(
        self, filenames: Sequence[str], target_dir: str
    ) -> dict[str, str]:
        if not self._integrations.cloudinary.is_configured():
            return {}
        return self._integrations.cloudinary.sync_latex_assets(
            target_dir, filenames=filenames
        )

    def _create_reasoner(
        self,
        provider: LLMProviderName,
        *,
        gemini_tier: str | None = None,
    ) -> ReasonerAgent:
        if self._reasoner_factory is not None:
            return self._reasoner_factory()
        return ReasonerAgent(provider=provider, gemini_tier=gemini_tier)

    def _create_coder(
        self,
        provider: LLMProviderName,
        *,
        gemini_tier: str | None = None,
    ) -> CoderAgent:
        if self._coder_factory is not None:
            return self._coder_factory()
        return CoderAgent(provider=provider, gemini_tier=gemini_tier)

    def _load_stage2_context(
        self,
        provider: LLMProviderName,
        strategy: str,
        language: str,
        document_type: DocumentType,
    ) -> tuple[PIIShield, str, dict[str, Any] | None, dict[str, Any] | None]:
        """Load sanitized candidate data once for Stage 2 shield, header, scaffold, and page cap."""
        raw_data = self.get_professional_snapshot()
        if not raw_data:
            return (PIIShield(), "", None, None)
        sanitized = sanitize_professional_data(
            raw_data, strategy, target_language=language
        )
        shield = self._build_pii_shield(provider, sanitized)
        header_block = format_verified_header_block(
            sanitized, strategy, language, document_type=document_type
        )
        return (shield, header_block, raw_data, sanitized)

    def _build_pii_shield(
        self,
        provider: LLMProviderName,
        professional_data: dict[str, Any] | None = None,
    ) -> PIIShield:
        if provider != "gemini":
            return PIIShield()
        data = (
            professional_data
            if professional_data is not None
            else self.get_professional_snapshot()
        )
        return PIIShield.from_professional_data(data)

    def _resolve_company_strategy(
        self,
        *,
        provider: LLMProviderName,
        company: str,
        role: str,
        country: str,
        job_description: str,
        requested_strategy: str,
        language: str,
        gemini_tier: str | None = None,
    ) -> StrategyResolution:
        if provider == "gemini" and self._integrations.gemini_research is not None:
            return self._integrations.gemini_research.resolve_strategy(
                company=company,
                role=role,
                country=country,
                job_description=job_description,
                requested_strategy=requested_strategy,
                language=language,
                gemini_tier=gemini_tier,
            )
        return self._integrations.company_research.resolve_strategy(
            company=company,
            role=role,
            country=country,
            job_description=job_description,
            requested_strategy=requested_strategy,
            language=language,
        )

    def _look_up_company(
        self, db_client: DatabaseClient, position: Position,
        req: GenerateRequest | ResolveStrategyRequest,
    ) -> StrategyResolution:
        """Research a company nobody looked up lately, and keep what is found."""
        provider = Config.resolve_provider(req.provider)
        research = partial(
            self._resolve_company_strategy, provider=provider, gemini_tier=req.gemini_tier
        )
        return look_up_company(db_client, position, research)

    @cached_property
    def _shared_db(self) -> DatabaseClient:
        """One connection pool for the whole service, opened when first needed."""
        cleanup = (
            self._integrations.cloudinary.delete_document_by_url
            if self._integrations.cloudinary.is_configured()
            else None
        )
        return DatabaseClient(cloudinary_cleanup=cleanup)

    def _register_artifact(self, pdf_path: str) -> str | None:
        if not pdf_path or not os.path.exists(pdf_path):
            return None
        artifact_id = uuid.uuid4().hex
        self._artifacts[artifact_id] = os.path.abspath(pdf_path)
        return artifact_id

    def _to_compile_response(self, result: CompileResult) -> CompileResponse:
        return build_compile_response(result, self._register_artifact(result.pdf_path))

    def get_health(self, *, live_probe: bool = False) -> HealthResponse:
        """Return runtime status and per-component live or static diagnostics."""
        return build_health_response(
            cloudinary_client=self._integrations.cloudinary,
            github_deploy=self._integrations.github_deploy,
            live_probe=live_probe,
        )

    def get_artifact_pdf_path(self, artifact_id: str) -> str:
        """Resolve an opaque artifact ID to its verified compiled PDF path."""
        pdf_path = self._artifacts.get(artifact_id)
        if not pdf_path or not os.path.exists(pdf_path):
            raise ArtifactNotFoundError(f"Compiled PDF artifact not found: {artifact_id}")
        return pdf_path

    def extract_jd_from_images(
        self, req: ExtractJdImageRequest
    ) -> ExtractJdImageResponse:
        """Extract application context from images via Gemini Vision or local Tesseract OCR."""
        extract_kwargs: dict[str, Any] = {
            "encoded_images": req.images,
            "local_paths": req.local_paths,
            "provider": req.provider,
        }
        if req.gemini_tier is not None:
            extract_kwargs["gemini_tier"] = req.gemini_tier
        extracted = self._integrations.jd_image_extractor.extract_from_inputs(
            **extract_kwargs
        )
        return ExtractJdImageResponse(
            job_description=extracted.job_description,
            role=extracted.role,
            company=extracted.company,
            country=extracted.country,
            content_type=extracted.content_type,
        )

    def resolve_strategy(
        self, req: ResolveStrategyRequest
    ) -> StrategyResolutionSchema:
        """Resolve strategy tier, language, and standard via web research + corpus calibration."""
        enriched_jd = enrich_networking_context(
            job_description=req.job_description,
            event_name=req.event_name,
            event_urls=req.event_urls,
            strategy=req.strategy,
        )
        db_client = self._db_factory()
        position = Position.of(req, enriched_jd)
        resolution = recall_company(db_client, position) or self._look_up_company(
            db_client, position, req
        )
        corpus = load_requested_corpus(db_client, req.professional_id)
        calibrated = calibrate_resolution_with_corpus(
            resolution,
            CorpusQuery(
                company=req.company,
                role=req.role,
                country=req.country,
                job_description=enriched_jd,
                requested_language=req.language,
            ),
            corpus,
        )
        return to_strategy_schema(calibrated)

    def run_stage1_blueprint(
        self,
        req: GenerateRequest,
        *,
        keep_alive: float | str | None = 0,
    ) -> BlueprintResponse:
        """Fetch MongoDB data, run web research + corpus calibration, and run Stage 1."""
        active_provider = Config.resolve_provider(req.provider)
        db_client = self._db_factory()
        professional_data = db_client.get_professional_data(req.professional_id)
        if not professional_data:
            raise ProfessionalNotFoundError()

        enriched_jd = enrich_networking_context(
            job_description=req.job_description,
            event_name=req.event_name,
            event_urls=req.event_urls,
            strategy=req.strategy,
        )
        position = Position.of(req, enriched_jd)
        raw_resolution = recall_company(db_client, position) or self._look_up_company(
            db_client, position, req
        )
        raw_prof_id = professional_data.get("_id")
        corpus = load_historical_corpus(db_client, raw_prof_id)
        query = CorpusQuery(
            company=req.company,
            role=req.role or "",
            country=req.country,
            job_description=enriched_jd,
            requested_language=req.language,
        )
        resolution = calibrate_resolution_with_corpus(raw_resolution, query, corpus)
        active_strategy = resolution.strategy
        active_language = resolution.resolved_language
        resolved_role, safe_company, safe_country = normalize_document_scope(
            active_strategy, req.role, req.company, req.country
        )
        target_doc: DocumentType = (
            "cover_letter" if req.document_mode == "cover_letter" else req.document_type
        )
        strategy_context = format_strategy_context_block(
            resolution, document_type=target_doc
        )
        exemplar_block = build_exemplar_for_provider(
            active_provider,
            target_doc,
            active_language,
            query,
            corpus,
            gemini_tier=req.gemini_tier,
        )
        full_strategy_ctx = (
            f"{strategy_context}\n\n{exemplar_block}" if exemplar_block else strategy_context
        )
        job_description = build_job_description(
            resolved_role, safe_company, safe_country, enriched_jd,
            strategy_context=full_strategy_ctx,
        )
        sanitized = sanitize_professional_data(
            professional_data, active_strategy, target_language=active_language
        )
        shield = self._build_pii_shield(active_provider, sanitized)
        is_free_gemini = active_provider == "gemini" and req.gemini_tier == "free"
        llm_candidate = prepare_llm_candidate_data(
            sanitized, active_strategy, target_doc,
            cultural_standard=resolution.cultural_standard,
            local_budget_jd=(
                enriched_jd if active_provider == "ollama" and not req.keep_entries else None
            ),
            collapse_coursework_end_date=is_free_gemini,
        )

        shared = start_selection(req, db_client, professional_data)
        if shared is None:
            raise ValueError(NOTHING_TO_KEEP_MESSAGE)
        blueprint = write_blueprint(
            BlueprintJob(
                reasoner=self._create_reasoner(active_provider, gemini_tier=req.gemini_tier),
                shield=shield,
                job_description=job_description,
                candidate=llm_candidate,
                sanitized=sanitized,
                strategy=active_strategy,
                document_type=target_doc,
                language=active_language,
                keep_alive=keep_alive,
                asked_for=f"{req.role or ''}\n{req.job_description}",
            ),
            shared,
        )

        return BlueprintResponse(
            professional_id=str(raw_prof_id) if raw_prof_id is not None else None,
            blueprint=blueprint,
            resolved_role=resolved_role,
            job_description_used=job_description,
            language=active_language,
            strategy=active_strategy,
            document_type=target_doc,
            strategy_resolution=to_strategy_schema(resolution),
            entry_ids=list(shared.entry_ids),
        )

    def compile_latex(
        self,
        req: CompileLatexRequest,
        *,
        professional_data: dict[str, Any] | None = None,
    ) -> CompileResponse:
        """Compile raw or edited LaTeX code locally and register the PDF artifact."""
        prof_doc = (
            professional_data
            if professional_data is not None
            else self.get_professional_snapshot()
        )
        max_pages = resolve_max_pages(req.strategy, req.document_type, prof_doc)
        safe_role, safe_company, safe_country = normalize_document_scope(
            req.strategy, req.role, req.company, req.country
        )
        result = self._compiler.compile_detailed(
            latex_code=req.latex_code,
            document_type=req.document_type,
            language=req.language,
            role=safe_role,
            company=safe_company,
            country=safe_country,
            strategy=req.strategy,
            max_pages=max_pages,
        )
        return self._to_compile_response(result)

    def _clean_latex(self, raw_latex: str) -> str:
        cleaned = self._compiler.clean_latex_code(raw_latex)
        return self._compiler.strip_latex_metadata(
            sanitize_repaired_latex_body(cleaned)
        )

    def _build_compile_fn(
        self,
        *,
        document_type: DocumentType,
        language: str,
        strategy: Any,
        role: str,
        company: str,
        country: str,
        professional_data: dict[str, Any] | None,
    ) -> Callable[[str], CompileResponse]:
        return lambda code: self.compile_latex(
            CompileLatexRequest(
                latex_code=code,
                document_type=document_type,
                language=language,
                strategy=strategy,
                role=role,
                company=company,
                country=country,
            ),
            professional_data=professional_data,
        )

    def _prepare_stage2_generation(
        self, req: GenerateLatexRequest
    ) -> tuple[Stage2RenderSpec, str, AutoRepairSpec]:
        """What writing a blueprint's LaTeX needs, what the Coder reads, and its repair."""
        active_provider = Config.resolve_provider(req.provider)
        shield, header_block, raw_data, sanitized = self._load_stage2_context(
            active_provider, req.strategy, req.language, req.document_type
        )
        coder = self._create_coder(active_provider, gemini_tier=req.gemini_tier)
        resolved_photo = resolve_photo_for_standard(
            req.document_type, req.cultural_standard, req.profile_photo
        )
        coder_input = (
            f"{header_block}\n\n{req.blueprint}" if header_block else req.blueprint
        )
        render_target = RepairTarget(
            document_type=req.document_type,
            language=req.language,
            strategy=req.strategy,
            profile_photo_filename=resolved_photo,
            cultural_standard=req.cultural_standard,
        )
        render_spec = Stage2RenderSpec(
            provider=active_provider,
            coder=coder,
            shield=shield,
            clean_fn=self._clean_latex,
            target=render_target,
            sanitized_data=sanitized,
            keep_alive=0,
        )
        compile_fn = self._build_compile_fn(
            document_type=req.document_type,
            language=req.language,
            strategy=req.strategy,
            role=req.role,
            company=req.company,
            country=req.country,
            professional_data=raw_data,
        )
        repair_spec = AutoRepairSpec(
            coder=coder,
            shield=shield,
            compile_fn=compile_fn,
            clean_fn=self._clean_latex,
            target=render_target,
            policy=RepairPolicy(max_attempts=Config.MAX_AUTO_REPAIR_ATTEMPTS),
        )
        return (render_spec, coder_input, repair_spec)

    def run_stage2_latex(
        self, req: GenerateLatexRequest
    ) -> LatexGenerationResponse:
        """Run Stage 2 (Coder) from a blueprint with optional auto-repaired compilation."""
        render_spec, coder_input, repair_spec = self._prepare_stage2_generation(req)
        cleaned_latex = generate_stage2_latex(render_spec, coder_input)
        compile_response: CompileResponse | None = None
        if req.compile_pdf:
            cleaned_latex, compile_response = compile_with_auto_repair(
                repair_spec, cleaned_latex
            )
        return LatexGenerationResponse(
            latex_code=cleaned_latex,
            compile_result=compile_response,
        )

    def _iter_stage2_latex_events(
        self, req: GenerateLatexRequest
    ) -> Iterator[str]:
        try:
            render_spec, coder_input, repair_spec = self._prepare_stage2_generation(req)
            steps = RunSteps.from_blueprint(render_spec.target.document, render_spec.provider)
            written: list[str] = []
            yield from stream_stage2_latex(
                render_spec, coder_input, steps, result_holder=written
            )

            all_succeeded = True
            if req.compile_pdf:
                holder: list[CompileResponse] = []
                yield from stream_compile_with_auto_repair(
                    repair_spec, written[-1], steps, result_holder=holder
                )
                if holder:
                    all_succeeded = holder[-1].success

            yield format_sse_event(
                "done",
                {
                    "success": all_succeeded,
                    "document_types": [req.document_type],
                    "languages": [req.language],
                },
            )
        except Exception as exc:  # pylint: disable=broad-exception-caught
            logger.exception("Stage 2 LaTeX stream failed")
            yield format_sse_event(
                "error", {"message": describe_error(exc)}
            )

    def stream_stage2_latex(self, req: GenerateLatexRequest) -> Iterator[str]:
        """Stream Stage 2 Coder + pdflatex progress with SSE keepalive heartbeats."""
        return stream_with_keepalive(self._iter_stage2_latex_events(req))

    def fix_latex(self, req: FixLatexRequest) -> LatexGenerationResponse:
        """Ask the Coder to repair LaTeX errors or page overflow and recompile."""
        active_provider = Config.resolve_provider(req.provider)
        shield = self._build_pii_shield(active_provider)
        coder = self._create_coder(active_provider, gemini_tier=req.gemini_tier)
        resolved_photo = resolve_photo_for_standard(
            req.document_type, req.cultural_standard, req.profile_photo
        )
        repaired_raw = coder.fix_latex(
            broken_latex=shield.mask_text(req.latex_code),
            error_feedback=shield.mask_text(req.error_feedback),
            document_type=req.document_type,
            strategy=req.strategy,
            profile_photo_filename=resolved_photo,
            target_language=req.language,
            page_count=req.page_count,
            keep_alive=0,
        )
        restored_latex = shield.restore_text(repaired_raw)
        cleaned_latex = self._clean_latex(restored_latex)

        compile_response: CompileResponse | None = None
        if req.compile_pdf:
            compile_response = self.compile_latex(
                CompileLatexRequest(
                    latex_code=cleaned_latex,
                    document_type=req.document_type,
                    language=req.language,
                    strategy=req.strategy,
                    role=req.role,
                    company=req.company,
                    country=req.country,
                )
            )
            cleaned_latex = compile_response.sanitized_latex

        return LatexGenerationResponse(
            latex_code=cleaned_latex,
            compile_result=compile_response,
        )

    def _stream_blueprint(
        self,
        ctx: StreamContext,
        models: StageModels,
        progress: StreamProgress,
        doc_type: DocumentType,
        strategy_sections: list[str],
    ) -> Generator[str, None, str]:
        """Stage 1 of a document: stream its step and its blueprint, and return the latter."""
        shared = progress.shared_selection
        language = ctx.resolution.resolved_language
        document = RunDocument(doc_type, language, ctx.resolution.strategy)
        yield progress.steps.begin(
            planning(
                document,
                same_entries=doc_type == "resume" and shared.lead is not None,
                kept=shared.kept_from_earlier(language),
            ),
            document,
        )
        doc_jd = build_blueprint_context(
            ctx, doc_type, strategy_sections, progress.resume_blueprint
        )
        blueprint = write_blueprint(build_blueprint_job(ctx, models, doc_type, doc_jd), shared)
        if doc_type == "resume":
            progress.resume_blueprint = blueprint
        payload = BlueprintResponse(
            professional_id=ctx.candidate.prof_id,
            blueprint=blueprint,
            resolved_role=ctx.resolved_role,
            job_description_used=doc_jd,
            language=language,
            strategy=ctx.resolution.strategy,
            document_type=doc_type,
            strategy_resolution=to_strategy_schema(ctx.resolution),
            entry_ids=list(shared.entry_ids),
        )
        yield format_sse_event("blueprint", payload.model_dump())
        return blueprint

    def _stream_single_document(
        self,
        ctx: StreamContext,
        models: StageModels | None,
        progress: StreamProgress,
        doc_type: DocumentType,
        *,
        is_last_doc: bool,
    ) -> Iterator[str]:
        finished = finished_document(ctx.req, doc_type, ctx.resolution.resolved_language)
        if should_use_deterministic_master_cv(ctx.resolution.strategy, doc_type):
            if finished is not None and finished.is_written:
                return
            compile_fn = self._build_compile_fn(
                document_type="resume", language=ctx.resolution.resolved_language,
                strategy="master_cv", role=ctx.resolved_role,
                company=ctx.req.company, country=ctx.req.country,
                professional_data=ctx.candidate.sanitized,
            )
            yield from stream_deterministic_master_cv(ctx, progress, self._clean_latex, compile_fn)
            return
        if models is None:
            raise RuntimeError("Stage models must be initialized for LLM pipeline runs.")

        active_strategy = ctx.resolution.strategy
        active_language = ctx.resolution.resolved_language
        shared = progress.shared_selection
        if finished is not None and finished.blueprint.strip() and doc_type == "resume":
            go_on_from(build_blueprint_job(ctx, models, doc_type, ""), finished, shared)
            progress.resume_blueprint = finished.blueprint
        if finished is not None and finished.is_written:
            return
        strategy_context = format_strategy_context_block(
            ctx.resolution, document_type=doc_type
        )
        active_provider = Config.resolve_provider(ctx.req.provider)
        exemplar_block = build_exemplar_for_provider(
            active_provider,
            doc_type,
            active_language,
            CorpusQuery(
                company=ctx.req.company,
                role=ctx.resolved_role,
                country=ctx.req.country,
                job_description=ctx.req.job_description,
                requested_language=ctx.req.language,
            ),
            ctx.corpus,
            gemini_tier=ctx.req.gemini_tier,
        )
        shield = ctx.candidate.pii_shield
        if finished is not None:
            blueprint = finished.blueprint
        else:
            sections = [strategy_context, exemplar_block] if exemplar_block else [strategy_context]
            blueprint = yield from self._stream_blueprint(ctx, models, progress, doc_type, sections)

        coder_keep_alive: float | str = 0 if is_last_doc else models.warm_keep_alive
        photo_for_doc = resolve_photo_for_document(
            doc_type, ctx.resolution, ctx.req.profile_photo
        )
        header_block = format_verified_header_block(
            ctx.candidate.sanitized,
            active_strategy,
            active_language,
            document_type=doc_type,
        )
        coder_sections = [strategy_context]
        if header_block:
            coder_sections.append(header_block)
        if doc_type == "cover_letter" and exemplar_block:
            coder_sections.append(exemplar_block)
        coder_sections.append(blueprint)
        render_target = RepairTarget(
            document_type=doc_type,
            language=active_language,
            strategy=active_strategy,
            profile_photo_filename=photo_for_doc,
            cultural_standard=ctx.resolution.cultural_standard,
        )
        written: list[str] = []
        yield from stream_stage2_latex(
            Stage2RenderSpec(
                provider=active_provider,
                coder=models.coder,
                shield=shield,
                clean_fn=self._clean_latex,
                target=render_target,
                sanitized_data=ctx.candidate.sanitized,
                keep_alive=coder_keep_alive,
            ),
            "\n\n".join(coder_sections),
            progress.steps,
            result_holder=written,
        )

        compile_fn = self._build_compile_fn(
            document_type=doc_type, language=active_language, strategy=active_strategy,
            role=ctx.resolved_role, company=ctx.req.company, country=ctx.req.country,
            professional_data=ctx.candidate.sanitized,
        )
        repair_spec = AutoRepairSpec(
            coder=models.coder, shield=shield, compile_fn=compile_fn,
            clean_fn=self._clean_latex, target=render_target,
            policy=RepairPolicy(
                keep_alive_during_repair=models.warm_keep_alive,
                keep_alive_final=coder_keep_alive,
                max_attempts=Config.MAX_AUTO_REPAIR_ATTEMPTS,
            ),
        )
        holder: list[CompileResponse] = []
        yield from stream_compile_with_auto_repair(
            repair_spec, written[-1], progress.steps, result_holder=holder
        )
        if holder:
            progress.all_succeeded = progress.all_succeeded and holder[-1].success

    def _iter_full_pipeline_events(self, req: GenerateRequest) -> Iterator[str]:
        try:
            active_provider = Config.resolve_provider(req.provider)
            documents = documents_of_run(req)
            steps = RunSteps.of_run(documents, active_provider)
            yield steps.begin(
                continuing()
                if req.finished
                else researching(
                    req.company, documents[0].strategy, reads_links=bool(req.event_urls)
                )
            )
            enriched_jd = enrich_networking_context(
                job_description=req.job_description,
                event_name=req.event_name,
                event_urls=req.event_urls,
                strategy=req.strategy,
            )
            if enriched_jd != req.job_description:
                req = req.model_copy(update={"job_description": enriched_jd})
            known = known_strategy(req)
            db_client = self._db_factory()
            position = Position.of(req, enriched_jd)
            recalled = None if known else recall_company(db_client, position)
            if recalled is not None:
                yield steps.within(using_known_company(req.company, recalled))
            found = known or recalled or self._look_up_company(db_client, position, req)

            yield steps.begin(reading_database())
            professional_data = db_client.get_professional_data(req.professional_id)
            if not professional_data:
                yield format_sse_event("error", {"message": NO_PROFILE_MESSAGE})
                return

            raw_prof_id = professional_data.get("_id")
            corpus = load_historical_corpus(db_client, raw_prof_id)
            resolution = known or calibrate_resolution_with_corpus(
                found,
                CorpusQuery(
                    company=req.company,
                    role=req.role or "",
                    country=req.country,
                    job_description=req.job_description,
                    requested_language=req.language,
                ),
                corpus,
            )
            yield format_sse_event(
                "strategy", to_strategy_schema(resolution).model_dump()
            )

            target_docs = resolve_target_documents(req)
            target_languages = resolve_target_languages(req, resolution.resolved_language)
            all_deterministic = all(
                should_use_deterministic_master_cv(resolution.strategy, d) for d in target_docs
            )
            models: StageModels | None = None
            if not all_deterministic:
                reasoner = self._create_reasoner(active_provider, gemini_tier=req.gemini_tier)
                coder = self._create_coder(active_provider, gemini_tier=req.gemini_tier)
                warm_keep_alive: float | str = (
                    Config.OLLAMA_KEEP_ALIVE
                    if active_provider == "ollama" and reasoner.model_name == coder.model_name
                    else 0
                )
                models = StageModels(
                    reasoner=reasoner, coder=coder, warm_keep_alive=warm_keep_alive
                )
            selection = start_selection(req, db_client, professional_data)
            if selection is None:
                yield format_sse_event("error", {"message": NOTHING_TO_KEEP_MESSAGE})
                return
            progress = StreamProgress(steps, shared_selection=selection)
            is_multi_lang_baseline = all(
                (
                    resolution.strategy in BASELINE_STRATEGIES,
                    len(target_languages) > 1,
                )
            )
            if is_multi_lang_baseline:
                for idx, lang in enumerate(target_languages):
                    lang_resolution = self._resolve_company_strategy(
                        provider=active_provider, company=req.company,
                        role=req.role or "", country=req.country,
                        job_description=req.job_description, requested_strategy=req.strategy,
                        language=lang, gemini_tier=req.gemini_tier,
                    )
                    lang_ctx = build_stream_context(
                        req, lang_resolution, professional_data, corpus, active_provider
                    )
                    yield from self._stream_single_document(
                        lang_ctx, models, progress, "resume",
                        is_last_doc=idx == len(target_languages) - 1,
                    )
            else:
                ctx = build_stream_context(
                    req, resolution, professional_data, corpus, active_provider
                )
                for idx, doc_type in enumerate(target_docs):
                    yield from self._stream_single_document(
                        ctx, models, progress, doc_type,
                        is_last_doc=idx == len(target_docs) - 1,
                    )

            yield format_sse_event(
                "done",
                {
                    "success": progress.all_succeeded,
                    "document_types": target_docs,
                    "languages": target_languages,
                },
            )
        except Exception as exc:  # pylint: disable=broad-exception-caught
            logger.exception("Full pipeline stream failed")
            yield format_sse_event(
                "error", {"message": describe_error(exc)}
            )

    def stream_full_pipeline(self, req: GenerateRequest) -> Iterator[str]:
        """Execute research + Stage 1 -> Stage 2 -> pdflatex compilation over SSE."""
        return stream_with_keepalive(self._iter_full_pipeline_events(req))

    def create_db_client(self) -> DatabaseClient:
        """Return a configured MongoDB client for profile and archive operations."""
        return self._db_factory()

    def get_cloudinary_client(self) -> CloudinaryClient:
        """Return the active Cloudinary client configured for this studio."""
        return self._integrations.cloudinary

    def get_latex_assets_dir(self) -> str:
        """Return the local directory caching managed LaTeX visual assets."""
        return self._compiler.assets_dir

    def trigger_portfolio_deploy(self) -> tuple[bool, str]:
        """Trigger a PLL-Portfolio rebuild via GitHub Actions when configured."""
        if not self._integrations.github_deploy.is_configured():
            return (False, "Website updates are not set up. Follow the setup steps in the README.")
        self._integrations.github_deploy.trigger_portfolio_deploy()
        return (True, "The website update started. It takes a few minutes.")

    def save_document(self, req: SaveDocumentRequest) -> SaveDocumentResponse:
        """Upload compiled PDF to Cloudinary (when configured) and persist to MongoDB."""
        return persist_compiled_document(
            req, pdf_path=self.get_artifact_pdf_path(req.artifact_id),
            db_client=self._db_factory(), cloudinary=self._integrations.cloudinary,
            github_deploy=self._integrations.github_deploy, log=logger,
        )
