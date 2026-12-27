"""
Pure pipeline context helpers and SSE serialization utilities for DocumentStudioService.
"""

from __future__ import annotations

import logging
import shutil
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from src.agents.coder import CoderAgent
from src.agents.reasoner import ReasonerAgent
from src.api.application_record import record_application
from src.api.http_errors import describe_error
from src.api.local_downloads import save_files_to_folder
from src.api.run_progress import RunSteps
from src.api.schemas import (
    CompileResponse,
    ComponentHealthSchema,
    CulturalStandardType,
    DiagnosticSchema,
    DocumentType,
    GenerateRequest,
    HealthResponse,
    SaveDocumentRequest,
    SaveDocumentResponse,
    StrategyResolutionSchema,
)
from src.config import Config, LLMProviderName
from src.db.client import DatabaseClient
from src.db.professional_crud import find_earlier_resume
from src.db.starting_resumes import find_starting_entries
from src.prompts.strategy_rules import is_one_page_resume
from src.utils.cloudinary_client import CloudinaryClient, build_baseline_filename
from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    sanitize_professional_data,
)
from src.utils.document_corpus import (
    CorpusQuery,
    HistoricalCorpus,
    build_exemplar_block,
)
from src.utils.document_standing import read_standings
from src.utils.document_types import stored_type
from src.utils.entry_refs import with_entry_refs
from src.utils.github_deploy import GitHubDeployClient
from src.utils.health_probes import run_health_probes
from src.utils.jd_image_extractor import is_tesseract_available
from src.utils.kept_entries import WrittenResume, choice_to_store
from src.utils.latex_scaffold import (
    extract_localized_str,
    format_localized_full_date,
    normalize_https_url,
)
from src.utils.networking_context import assemble_networking_job_description
from src.utils.pdf_compiler import (
    CompileResult,
)
from src.utils.pii_shield import PIIShield
from src.utils.quoted_page import with_page_rule
from src.utils.shared_selection import EarlierResumeError, SharedSelection
from src.utils.strategy_context import format_strategy_context_block
from src.utils.strategy_resolution import StrategyResolution
from src.utils.target_context import describe_target
from src.utils.target_language import ResolvedLanguage, normalize_explicit_language
from src.utils.track_record import TrackRecord, read_track_record

logger = logging.getLogger(__name__)

NO_PROFILE_MESSAGE = "No professional data found. Fill in your Career Database first."

NOTHING_TO_KEEP_MESSAGE = (
    "No saved Generalist Online Resume has entries to keep. Let AI choose the entries instead."
)

_DEFAULT_ROLE_BY_STRATEGY: dict[str, str] = {
    "networking_resume": "general-tech-in-person-networking",
    "master_cv": "master-cv",
    "generalist_online_resume": "generalist-online-resume",
}

_BASELINE_METADATA_ROLE: dict[str, str] = {
    "master_cv": "Master CV",
    "generalist_online_resume": "Generalist Online Resume",
}


def normalize_document_scope(
    strategy: str,
    role: str | None,
    company: str,
    country: str,
) -> tuple[str, str, str]:
    """
    Canonicalize `(role, company, country)` for file naming.
    Baseline tiers (`master_cv`, `generalist_online_resume`) always use canonical
    `master-cv` / `generalist-online-resume` slugs with `none` company and country.
    """
    if strategy in _BASELINE_METADATA_ROLE:
        return (_DEFAULT_ROLE_BY_STRATEGY[strategy], "none", "none")
    return (resolve_role(role, strategy), company, country)


def format_verified_header_block(
    sanitized_data: dict[str, Any] | None,
    strategy: str,
    language: str,
    document_type: DocumentType = "resume",
    current_date: date | None = None,
) -> str:
    """
    Build a canonical verified candidate contact/header block for Stage 2 (Coder)
    so the LaTeX generator never hallucinates emails, phone numbers, or URLs.
    """
    if not isinstance(sanitized_data, dict):
        return ""
    name = str(sanitized_data.get("name") or "").strip()
    location = extract_localized_str(sanitized_data.get("location"), language)
    contact = sanitized_data.get("contact")
    contact_map = contact if isinstance(contact, dict) else {}

    lines = [
        "Verified Candidate Header Metadata (copy verbatim; NEVER invent or alter contact values):"
    ]
    if name:
        lines.append(f"- Full Name (standard black \\textbf{{...}}): {name}")
    if location:
        lines.append(f"- Location: {location}")

    raw_phone = str(contact_map.get("phone") or "").strip()
    if strategy == "generalist_online_resume":
        lines.append("- Phone: OMITTED (public online resume — NEVER print any phone number)")
    elif raw_phone:
        lines.append(f"- Phone: {raw_phone}")

    raw_email = str(contact_map.get("email") or "").strip()
    if raw_email:
        lines.append(
            f"- Email (MUST wrap as \\href{{mailto:{raw_email}}}{{{raw_email}}}): {raw_email}"
        )

    for field_key, label in (
        ("linkedin", "LinkedIn"),
        ("github", "GitHub"),
        ("website", "Website"),
    ):
        raw_url = str(contact_map.get(field_key) or "").strip()
        if raw_url:
            full_url, display = normalize_https_url(raw_url)
            lines.append(
                f"- {label} (MUST wrap as \\href{{{full_url}}}{{{display}}}): {display}"
            )

    if document_type == "cover_letter":
        lines.append(
            f"- Letter Date (use verbatim instead of \\today): "
            f"{format_localized_full_date(language, current_date)}"
        )

    return "\n".join(lines) if len(lines) > 1 else ""


def resolve_photo_for_standard(
    doc_type: DocumentType,
    cultural_standard: CulturalStandardType | None,
    requested_photo: str | None,
) -> str | None:
    """Resolve profile photo filename from explicit cultural standard (None for cover letters)."""
    if doc_type == "cover_letter":
        return None
    if requested_photo is not None:
        return requested_photo
    if cultural_standard == "anglo_saxon":
        return "NONE (Anglo-Saxon standard excludes profile photo)"
    return None


def resolve_role(role: str | None, strategy: str) -> str:
    """Resolve explicit role slug or strategy-specific default role."""
    if role and role.strip():
        return role.strip()
    return _DEFAULT_ROLE_BY_STRATEGY.get(strategy, "software-engineer-embedded-linux")


def enrich_networking_context(
    *,
    job_description: str,
    event_name: str = "",
    event_urls: list[str] | None = None,
    strategy: str = "auto",
) -> str:
    """Enrich job description with optional Networking Handout event/URL context."""
    return assemble_networking_job_description(
        base_jd=job_description,
        event_name=event_name,
        event_urls=event_urls or (),
        extract_embedded_urls=strategy == "networking_resume",
    )


def build_job_description(
    role: str,
    company: str,
    country: str,
    raw_jd: str,
    strategy_context: str = "",
) -> str:
    """Assemble contextualized job description sections for Reasoner consumption."""
    sections = [f"Target Context: {describe_target(role, company, country)}"]
    if strategy_context.strip():
        sections.append(strategy_context.strip())
    cleaned_jd = raw_jd.strip()
    if cleaned_jd:
        sections.append(with_page_rule(cleaned_jd))
    return "\n\n".join(sections)


def to_strategy_schema(resolution: StrategyResolution) -> StrategyResolutionSchema:
    """Convert internal StrategyResolution dataclass into Pydantic API response schema."""
    return StrategyResolutionSchema(
        strategy=resolution.strategy,
        cultural_standard=resolution.cultural_standard,
        resolved_language=resolution.resolved_language,
        company_type=resolution.company_type,
        origin_country=resolution.origin_country,
        rationale=resolution.rationale,
        company_summary=resolution.company_summary,
        engineering_focus=resolution.engineering_focus,
        sources=list(resolution.sources),
        corpus_precedent=resolution.corpus_precedent,
        researched_on=resolution.researched_on,
    )


def resolve_target_documents(req: GenerateRequest) -> list[DocumentType]:
    """Expand document_mode/document_type into an ordered list of target document types."""
    mode = req.document_mode or req.document_type
    if mode == "both":
        return ["resume", "cover_letter"]
    return [mode]


def resolve_target_languages(
    req: GenerateRequest, fallback_language: ResolvedLanguage
) -> list[ResolvedLanguage]:
    """Deduplicate and normalize requested target languages for multi-language runs."""
    if not req.languages:
        return [fallback_language]
    resolved: list[ResolvedLanguage] = []
    for raw in req.languages:
        norm = normalize_explicit_language(raw)
        if norm is not None and norm not in resolved:
            resolved.append(norm)
    return resolved or [fallback_language]


def resolve_photo_for_document(
    doc_type: DocumentType,
    resolution: StrategyResolution,
    requested_photo: str | None,
) -> str | None:
    """Resolve strategy-appropriate profile photo filename (always None for cover letters)."""
    if doc_type == "cover_letter":
        return None
    if requested_photo is not None:
        return requested_photo
    if resolution.cultural_standard == "anglo_saxon":
        return "NONE (Anglo-Saxon standard excludes profile photo)"
    return None


@dataclass(frozen=True)
class CandidatePayload:
    """Sanitized MongoDB professional payload paired with its reversible PII shield."""

    sanitized: dict[str, Any]
    pii_shield: PIIShield = field(default_factory=PIIShield)
    prof_id: str | None = None
    header_block: str = ""


@dataclass(frozen=True)
class StreamContext:
    """Immutable shared context across all documents in a single SSE pipeline run."""

    req: GenerateRequest
    resolution: StrategyResolution
    resolved_role: str
    base_job_description: str
    candidate: CandidatePayload
    corpus: HistoricalCorpus = field(default_factory=HistoricalCorpus)
    track_record: TrackRecord = field(default_factory=TrackRecord)


def build_compile_response(
    result: CompileResult, artifact_id: str | None
) -> CompileResponse:
    """Convert an internal `CompileResult` into the public `CompileResponse` schema."""
    return CompileResponse(
        artifact_id=artifact_id,
        success=result.success,
        pdf_path=result.pdf_path,
        tex_path=result.tex_path,
        sanitized_latex=result.sanitized_latex,
        log_output=result.log_output,
        diagnostics=[
            DiagnosticSchema(
                message=diag.message,
                line=diag.line,
                severity=diag.severity,
            )
            for diag in result.diagnostics
        ],
        page_count=result.page_count,
        page_overflow=result.page_overflow,
        max_pages=result.max_pages,
    )


def build_stream_context(
    req: GenerateRequest,
    resolution: StrategyResolution,
    professional_data: dict[str, Any],
    corpus: HistoricalCorpus,
    provider: LLMProviderName,
) -> StreamContext:
    """Build immutable per-run context with language-sanitized data and PII shield."""
    resolved_role, safe_company, safe_country = normalize_document_scope(
        resolution.strategy, req.role, req.company, req.country
    )
    raw_prof_id = professional_data.get("_id")
    sanitized = sanitize_professional_data(
        professional_data,
        resolution.strategy,
        target_language=resolution.resolved_language,
    )
    pii_shield = (
        PIIShield.from_professional_data(sanitized)
        if provider == "gemini"
        else PIIShield()
    )
    header_block = format_verified_header_block(
        sanitized,
        resolution.strategy,
        resolution.resolved_language,
        document_type="resume",
    )
    return StreamContext(
        req=req,
        resolution=resolution,
        resolved_role=resolved_role,
        base_job_description=build_job_description(
            resolved_role,
            safe_company,
            safe_country,
            req.job_description,
            strategy_context=format_strategy_context_block(resolution),
        ),
        candidate=CandidatePayload(
            sanitized=sanitized,
            pii_shield=pii_shield,
            prof_id=str(raw_prof_id) if raw_prof_id is not None else None,
            header_block=header_block,
        ),
        corpus=corpus,
        track_record=read_track_record(
            corpus, resolution.strategy, req.role or "", professional_data
        ),
    )


def prepare_llm_candidate_data(
    sanitized: dict[str, Any],
    strategy: str,
    document_type: DocumentType,
    *,
    cultural_standard: str | None = None,
    local_budget_jd: str | None = None,
    collapse_coursework_end_date: bool = False,
) -> dict[str, Any]:
    """
    Return a strategy- and document-type-compacted candidate dict for LLM input.

    A resume's entries carry a `ref`, so the blueprint can say which ones it chose.
    """
    return compact_professional_data_for_llm(
        with_entry_refs(sanitized) if document_type == "resume" else sanitized,
        strategy,
        document_type=document_type,
        cultural_standard=cultural_standard,
        local_budget_jd=local_budget_jd,
        collapse_coursework_end_date=collapse_coursework_end_date,
    )


def build_exemplar_for_provider(
    active_provider: str,
    doc_type: DocumentType,
    language: ResolvedLanguage,
    query: CorpusQuery,
    corpus: HistoricalCorpus,
    *,
    gemini_tier: str | None = "paid",
) -> str:
    """
    An earlier letter as an example of the person's tone, for a letter by a paid cloud model.
    The smaller models copy what an example says, and a resume needs none.
    """
    if doc_type != "cover_letter" or active_provider == "ollama" or gemini_tier == "free":
        return ""
    return build_exemplar_block(language, query, corpus)


def takes_earlier_entries(req: GenerateRequest, document_type: DocumentType) -> bool:
    """Whether a document shows the entries of an earlier resume, whatever the local budget."""
    return document_type == "resume" and bool(req.keep_entries or req.start_from_resume)


def start_selection(
    req: GenerateRequest, db_client: DatabaseClient, profile: dict[str, Any]
) -> SharedSelection:
    """The choice a run starts from, or an `EarlierResumeError` when it has nothing to keep."""
    if req.keep_entries:
        earlier = find_earlier_resume(db_client, profile)
        if earlier is None:
            raise EarlierResumeError(NOTHING_TO_KEEP_MESSAGE)
        return SharedSelection(earlier=earlier)
    # A resume that an earlier run planned already keeps the entries of its plan.
    documents = req.finished.documents if req.finished else []
    is_planned = any(document.document_type == "resume" for document in documents)
    if req.start_from_resume and not is_planned:
        entries = find_starting_entries(db_client, profile, req.start_from_resume)
        return SharedSelection(starting_ids=frozenset(entry.entry_id for entry in entries))
    return SharedSelection()


def load_historical_corpus(
    db_client: DatabaseClient, professional_id: Any
) -> HistoricalCorpus:
    """
    The saved resumes and cover letters of one person, and how well each one did. Without a
    person there are none, because everybody else's are not theirs, and a database that fails
    does not stop a run.
    """
    if professional_id is None:
        return HistoricalCorpus()
    try:
        resumes = db_client.get_historical_documents(
            "resumes", professional_id=professional_id
        )
        cover_letters = db_client.get_historical_documents(
            "coverLetters", professional_id=professional_id
        )
        return HistoricalCorpus(
            resumes=tuple(resumes) if isinstance(resumes, list) else (),
            cover_letters=(
                tuple(cover_letters) if isinstance(cover_letters, list) else ()
            ),
            standings=read_standings(db_client.get_application_outcomes(professional_id)),
        )
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.debug("Skipping historical corpus calibration: %s", exc)
        return HistoricalCorpus()


def load_requested_corpus(
    db_client: DatabaseClient, professional_id: str | None
) -> HistoricalCorpus:
    """The documents of the person a request names, or else of the one in the database."""
    try:
        profile = db_client.get_professional_data(professional_id)
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.debug("Skipping historical corpus calibration: %s", exc)
        return HistoricalCorpus()
    return load_historical_corpus(db_client, (profile or {}).get("_id"))


@dataclass(frozen=True)
class StageModels:
    """Instantiated Reasoner and Coder agents plus warm keep_alive policy."""

    reasoner: ReasonerAgent
    coder: CoderAgent
    warm_keep_alive: float | str


@dataclass
class StreamProgress:
    """
    Mutable cross-document progress tracked during a single SSE stream run.

    `shared_selection` is set when one resume is written in several languages.
    """

    steps: RunSteps
    resume_blueprint: str = ""
    all_succeeded: bool = True
    shared_selection: SharedSelection = field(default_factory=SharedSelection)


def build_document_record(
    req: SaveDocumentRequest,
    professional_id: Any,
    pdf_url: str,
) -> dict[str, Any]:
    """Construct the MongoDB `resumes` / `coverLetters` persistence document payload."""
    is_baseline = req.strategy in _BASELINE_METADATA_ROLE
    target_role = (
        _BASELINE_METADATA_ROLE[req.strategy] if is_baseline else req.role
    )
    target_company = "none" if is_baseline else req.company
    target_country = "none" if is_baseline else req.country
    return {
        "professionalId": professional_id,
        "metadata": {
            "generatedAt": datetime.now(UTC).isoformat(),
            "targetLanguage": req.language,
            "targetRole": target_role,
            "targetCompany": target_company,
            "targetCountry": target_country,
            "templateUsed": stored_type(req.document_type, req.strategy),
        },
        "finalOutput": {
            "latexPromptContext": req.blueprint,
            "rawLatexCode": req.latex_code,
            "pdfUrl": pdf_url,
        },
    }


def cleanup_superseded_baseline_in_cloudinary(
    cloudinary: CloudinaryClient,
    *,
    document_type: DocumentType,
    language: str,
    strategy: str,
    keep_public_id: str | None,
) -> None:
    """Best-effort Cloudinary folder sweep removing older raw/image baseline PDFs."""
    if any(
        (
            document_type != "resume",
            strategy not in _BASELINE_METADATA_ROLE,
            not keep_public_id,
        )
    ):
        return
    assert keep_public_id is not None
    try:
        cloudinary.cleanup_superseded_baseline_assets(
            language=language,
            strategy=strategy,
            keep_public_id=keep_public_id,
        )
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning(
            "Failed to sweep superseded Cloudinary baseline assets for %s (%s): %s",
            strategy,
            language,
            exc,
        )


def persist_compiled_document(
    req: SaveDocumentRequest,
    *,
    pdf_path: str,
    db_client: DatabaseClient,
    cloudinary: CloudinaryClient,
    github_deploy: GitHubDeployClient,
    log: logging.Logger | None = None,
) -> SaveDocumentResponse:
    """Upload PDF to Cloudinary (when configured), save MongoDB record, and trigger deploy."""
    active_logger = log or logger
    uploaded = False
    pdf_url = pdf_path
    uploaded_public_id: str | None = None
    if req.upload_to_cloudinary and cloudinary.is_configured():
        upload_result = cloudinary.upload_document(
            pdf_path,
            document_type=req.document_type,
            language=req.language,
            public_filename=build_baseline_filename(
                req.strategy, req.language, req.document_type
            ),
        )
        pdf_url = upload_result.secure_url
        uploaded_public_id = upload_result.public_id
        uploaded = True

    professional_id: Any = req.professional_id
    profile: dict[str, Any] | None = None
    is_one_page = is_one_page_resume(req.document_type, req.strategy)
    if not professional_id or is_one_page:
        profile = db_client.get_professional_data(professional_id)
    if not professional_id and profile is not None:
        professional_id = profile.get("_id")

    metadata = build_document_record(req, professional_id, pdf_url)
    if is_one_page and profile is not None:
        resume = WrittenResume(req.blueprint, req.latex_code, req.language)
        metadata["resumeChoice"] = choice_to_store(profile, req.strategy, resume, req.entry_ids)
    if req.document_type == "resume":
        record_id = db_client.save_resume(metadata)
        if uploaded:
            cleanup_superseded_baseline_in_cloudinary(
                cloudinary,
                document_type=req.document_type,
                language=req.language,
                strategy=req.strategy,
                keep_public_id=uploaded_public_id,
            )
    else:
        record_id = db_client.save_cover_letter(metadata)

    application, application_problem = record_application(
        db_client,
        professional_id=professional_id,
        document_type=req.document_type,
        strategy=req.strategy,
        record_id=record_id,
        company=req.company,
        role=req.role,
        country=req.country,
        context=req.application,
    )

    deploy_triggered, deploy_problem = False, ""
    if all(
        (
            req.document_type == "resume",
            req.strategy == "generalist_online_resume",
            uploaded,
            req.trigger_portfolio_deploy,
            github_deploy.is_configured(),
        )
    ):
        try:
            github_deploy.trigger_portfolio_deploy()
            deploy_triggered = True
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            deploy_problem = describe_error(exc)
            active_logger.warning(
                "Saved resume '%s', but failed to trigger portfolio redeploy: %s",
                record_id,
                exc,
            )

    return SaveDocumentResponse(
        record_id=record_id,
        pdf_url=pdf_url,
        uploaded_to_cloudinary=uploaded,
        portfolio_deploy_triggered=deploy_triggered,
        portfolio_deploy_problem=deploy_problem,
        application=application,
        application_problem=application_problem,
    )


def export_pdf_paths_to_directory(
    pdf_paths: Sequence[str],
    destination_dir: str,
) -> tuple[str, list[str]]:
    """
    Copy compiled PDFs into a folder the user picked, under their own names:
    the folder checks and the never-replace rule of the other downloads apply.
    """
    return save_files_to_folder(
        [(Path(raw).name or "document.pdf", Path(raw).read_bytes()) for raw in pdf_paths],
        destination_dir,
    )


def build_health_response(
    *,
    cloudinary_client: CloudinaryClient,
    github_deploy: GitHubDeployClient,
    live_probe: bool = False,
) -> HealthResponse:
    """Assemble live or static backend component diagnostics for `/api/health`."""
    active_provider = Config.resolve_provider(None)
    probe_results = run_health_probes(
        cloudinary_client=cloudinary_client,
        github_deploy=github_deploy,
        live_probe=live_probe,
    )
    return HealthResponse(
        status="ok",
        probed=live_probe,
        active_provider=active_provider,
        gemini_configured=Config.is_gemini_configured(),
        gemini_free_configured=Config.is_gemini_free_configured(),
        gemini_model=Config.GEMINI_REASONER_MODEL,
        gemini_free_model=Config.GEMINI_FREE_REASONER_MODEL,
        ollama_model=Config.REASONER_MODEL,
        ollama_coder_model=Config.CODER_MODEL,
        ollama_num_threads=Config.OLLAMA_NUM_THREADS,
        tesseract_available=is_tesseract_available(),
        reasoner_model=Config.get_stage_model(active_provider, "reasoner"),
        coder_model=Config.get_stage_model(active_provider, "coder"),
        reasoner_think=Config.get_stage_think(active_provider, "reasoner"),
        coder_think=Config.CODER_THINK,
        ollama_num_ctx=Config.OLLAMA_NUM_CTX,
        pdflatex_available=shutil.which("pdflatex") is not None,
        cloudinary_configured=cloudinary_client.is_configured(),
        github_deploy_configured=github_deploy.is_configured(),
        components=[
            ComponentHealthSchema(
                id=item.component_id,
                name=item.name,
                status=item.status,
                detail=item.detail,
                required=item.required,
            )
            for item in probe_results
        ],
    )
