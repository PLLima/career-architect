"""
Pure pipeline context helpers and SSE serialization utilities for DocumentStudioService.
"""

from __future__ import annotations

import json
import logging
import queue
import shutil
import threading
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from src.agents.coder import CoderAgent
from src.agents.reasoner import ReasonerAgent
from src.api.http_errors import describe_error
from src.api.local_downloads import save_files_to_folder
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
from src.utils.cloudinary_client import CloudinaryClient, build_baseline_filename
from src.utils.company_research import (
    ResolvedLanguage,
    StrategyResolution,
    format_strategy_context_block,
    normalize_explicit_language,
)
from src.utils.count_of import count_of
from src.utils.data_sanitizer import (
    compact_professional_data_for_llm,
    sanitize_professional_data,
)
from src.utils.document_corpus import (
    CorpusQuery,
    HistoricalCorpus,
    build_exemplar_block,
)
from src.utils.github_deploy import GitHubDeployClient
from src.utils.health_probes import run_health_probes
from src.utils.jd_image_extractor import is_tesseract_available
from src.utils.latex_scaffold import (
    assemble_local_latex_document,
    build_local_latex_scaffold,
    extract_localized_str,
    format_localized_full_date,
    normalize_https_url,
)
from src.utils.layout_fit import fit_on_pages
from src.utils.letter_editing import finish_letter
from src.utils.networking_context import assemble_networking_job_description
from src.utils.pdf_compiler import (
    CompileResult,
    LatexDiagnostic,
    build_auto_repair_feedback,
)
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import SharedSelection, with_entry_refs
from src.utils.target_context import describe_target

logger = logging.getLogger(__name__)

NO_PROFILE_MESSAGE = "No professional data found. Fill in your Career Database first."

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


def format_sse_event(event: str, data: dict[str, Any]) -> str:
    """Serialize a named Server-Sent Event frame with JSON payload."""
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


def stream_with_keepalive(
    source: Iterator[str],
    *,
    heartbeat_seconds: float = 12.0,
) -> Iterator[str]:
    """
    Pump an SSE string iterator in a background thread and emit standard SSE
    comment heartbeats (`: keepalive\\n\\n`) whenever generation stays silent
    longer than `heartbeat_seconds`, preventing WebKitGTK/libsoup idle timeouts.
    """
    sentinel = object()
    event_queue: queue.Queue[object] = queue.Queue()

    def _producer() -> None:
        try:
            for chunk in source:
                event_queue.put(chunk)
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            event_queue.put(
                format_sse_event(
                    "error", {"message": describe_error(exc)}
                )
            )
        finally:
            event_queue.put(sentinel)

    worker = threading.Thread(target=_producer, daemon=True)
    worker.start()

    while True:
        try:
            item = event_queue.get(timeout=heartbeat_seconds)
        except queue.Empty:
            yield ": keepalive\n\n"
            continue
        if item is sentinel:
            break
        yield str(item)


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
        sections.append(cleaned_jd)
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
    Return a historical exemplar block for Paid Cloud runs, or empty for
    bounded local Ollama and Free Tier (`gemini-3.5-flash-lite`) runs so
    smaller models never imitate raw `.tex` syntax inside Stage 1 blueprints.
    """
    if active_provider == "ollama" or gemini_tier == "free":
        return ""
    return build_exemplar_block(doc_type, language, query, corpus, max_chars=1000)


def load_historical_corpus(
    db_client: DatabaseClient, professional_id: Any | None = None
) -> HistoricalCorpus:
    """Safely fetch historical resumes and cover letters without failing on empty DB."""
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
        )
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.debug("Skipping historical corpus calibration: %s", exc)
        return HistoricalCorpus()


@dataclass(frozen=True)
class RepairTarget:
    """Document metadata passed to Stage 2 Coder generation and automatic repair."""

    document_type: DocumentType
    language: str
    strategy: str
    profile_photo_filename: str | None
    cultural_standard: CulturalStandardType | None = None


@dataclass(frozen=True)
class Stage2RenderSpec:
    """Parameters for invoking Stage 2 Coder with optional local deterministic scaffolding."""

    provider: LLMProviderName
    coder: CoderAgent
    shield: PIIShield
    clean_fn: Callable[[str], str]
    target: RepairTarget
    sanitized_data: dict[str, Any] | None = None
    keep_alive: float | str = 0


def generate_stage2_latex(
    spec: Stage2RenderSpec,
    coder_input: str,
) -> str:
    """
    Run Stage 2 Coder, assemble the deterministic LaTeX scaffold when active
    (Local Ollama always; Cloud Gemini when `USE_LATEX_SCAFFOLD=True`), edit the wording
    of a cover letter, and sanitize.
    """
    use_scaffold = spec.provider == "ollama" or Config.USE_LATEX_SCAFFOLD
    target = spec.target
    if use_scaffold:
        raw_latex = spec.coder.generate_latex(
            filtered_content=spec.shield.mask_text(coder_input),
            document_type=target.document_type,
            strategy=target.strategy,
            profile_photo_filename=target.profile_photo_filename,
            target_language=target.language,
            keep_alive=spec.keep_alive,
            cultural_standard=target.cultural_standard,
            use_local_scaffold=True,
        )
    else:
        raw_latex = spec.coder.generate_latex(
            filtered_content=spec.shield.mask_text(coder_input),
            document_type=target.document_type,
            strategy=target.strategy,
            profile_photo_filename=target.profile_photo_filename,
            target_language=target.language,
            keep_alive=spec.keep_alive,
        )
    restored = spec.shield.restore_text(raw_latex)
    if use_scaffold:
        scaffold = build_local_latex_scaffold(
            spec.sanitized_data,
            strategy=target.strategy,
            document_type=target.document_type,
            target_language=target.language,
            cultural_standard=target.cultural_standard,
            profile_photo_filename=target.profile_photo_filename,
        )
        restored = assemble_local_latex_document(scaffold, restored)
    if target.document_type == "cover_letter":
        restored = finish_letter(restored, spec.coder, spec.shield, target.language)
    return spec.clean_fn(restored)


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

    resume_blueprint: str = ""
    all_succeeded: bool = True
    shared_selection: SharedSelection | None = None


@dataclass(frozen=True)
class RepairPolicy:
    """Bounded retry and Ollama keep_alive policy for automatic LaTeX self-repair."""

    keep_alive_during_repair: float | str = 0
    keep_alive_final: float | str = 0
    max_attempts: int = Config.MAX_AUTO_REPAIR_ATTEMPTS


@dataclass(frozen=True)
class AutoRepairSpec:
    """Parameters governing automatic Stage 2 LaTeX compile-error and overflow self-repair."""

    coder: CoderAgent
    shield: PIIShield
    compile_fn: Callable[[str], CompileResponse]
    clean_fn: Callable[[str], str]
    target: RepairTarget
    policy: RepairPolicy = field(default_factory=RepairPolicy)


def _is_repairable_compile_outcome(resp: CompileResponse) -> bool:
    if resp.success and not resp.page_overflow:
        return False
    missing_pdflatex = all(
        (
            not resp.success,
            bool(resp.diagnostics),
            all("pdflatex not found" in d.message.lower() for d in resp.diagnostics),
        )
    )
    return not missing_pdflatex


def _format_auto_repair_status(
    resp: CompileResponse,
    doc_label: str,
    lang_tag: str,
    attempt: int,
    max_attempts: int,
) -> str:
    err_count = len(resp.diagnostics)
    has_compile_err = not resp.success
    has_overflow = resp.page_overflow
    max_p = resp.max_pages if resp.max_pages is not None else 1
    pages = resp.page_count

    if has_compile_err and has_overflow:
        return (
            f"Detected {count_of(err_count or 1, 'compile error')} and page overflow "
            f"({pages}/{max_p} pages) in {doc_label} ({lang_tag}) — "
            f"auto-repairing (attempt {attempt}/{max_attempts})..."
        )
    if has_compile_err:
        return (
            f"Detected {count_of(err_count or 1, 'LaTeX compile error')} in "
            f"{doc_label} ({lang_tag}) — auto-repairing "
            f"(attempt {attempt}/{max_attempts})..."
        )
    return (
        f"{doc_label} ({lang_tag}) overflowed to {pages} pages (max {max_p}) — "
        f"auto-tightening layout (attempt {attempt}/{max_attempts})..."
    )


def stream_compile_with_auto_repair(
    spec: AutoRepairSpec,
    initial_latex: str,
    *,
    result_holder: list[CompileResponse] | None = None,
) -> Iterator[str]:
    """
    Compile LaTeX, tighten the spacing of a document that runs past its last page, and
    invoke bounded `CoderAgent.fix_latex()` passes for compile errors and for text that
    is still too long, streaming `status`, `latex`, and final `compiled` SSE events.
    """
    target = spec.target
    policy = spec.policy
    doc_label = "Resume" if target.document_type == "resume" else "Cover Letter"
    lang_tag = target.language.upper()
    current_latex = initial_latex

    yield format_sse_event(
        "status",
        {
            "stage": "compiler",
            "document_type": target.document_type,
            "language": target.language,
            "message": f"Compiling {doc_label} ({lang_tag}) PDF with pdflatex...",
        },
    )
    first_response = spec.compile_fn(current_latex)
    compile_response = fit_on_pages(spec.compile_fn, first_response, target.document_type)
    current_latex = compile_response.sanitized_latex
    if compile_response is not first_response:
        yield format_sse_event(
            "latex",
            {
                "document_type": target.document_type,
                "language": target.language,
                "latex_code": current_latex,
            },
        )

    attempt = 0
    while attempt < policy.max_attempts and _is_repairable_compile_outcome(
        compile_response
    ):
        attempt += 1
        yield format_sse_event(
            "status",
            {
                "stage": "repair",
                "document_type": target.document_type,
                "language": target.language,
                "attempt": attempt,
                "max_attempts": policy.max_attempts,
                "message": _format_auto_repair_status(
                    compile_response,
                    doc_label,
                    lang_tag,
                    attempt,
                    policy.max_attempts,
                ),
            },
        )
        diag_tuples = tuple(
            LatexDiagnostic(
                message=d.message,
                line=d.line,
                severity=d.severity,
            )
            for d in compile_response.diagnostics
        )
        feedback = build_auto_repair_feedback(
            diag_tuples,
            compile_response.page_count,
            compile_response.page_overflow,
            compile_response.max_pages,
        )
        if not feedback:
            feedback = (
                "LaTeX compilation failed without explicit line diagnostics. "
                "Inspect syntax, braces, and environments and emit valid compilable LaTeX."
            )
        keep_alive = (
            policy.keep_alive_final
            if attempt >= policy.max_attempts
            else policy.keep_alive_during_repair
        )
        try:
            repaired_raw = spec.coder.fix_latex(
                broken_latex=spec.shield.mask_text(current_latex),
                error_feedback=spec.shield.mask_text(feedback),
                document_type=target.document_type,
                strategy=target.strategy,
                profile_photo_filename=target.profile_photo_filename,
                target_language=target.language,
                page_count=compile_response.page_count,
                keep_alive=keep_alive,
            )
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.warning(
                "Automatic LaTeX repair attempt %d/%d failed for %s (%s): %s",
                attempt,
                policy.max_attempts,
                doc_label,
                lang_tag,
                exc,
            )
            break

        restored_latex = spec.shield.restore_text(repaired_raw)
        current_latex = spec.clean_fn(restored_latex)
        yield format_sse_event(
            "latex",
            {
                "document_type": target.document_type,
                "language": target.language,
                "latex_code": current_latex,
            },
        )
        yield format_sse_event(
            "status",
            {
                "stage": "compiler",
                "document_type": target.document_type,
                "language": target.language,
                "message": (
                    f"Recompiling repaired {doc_label} ({lang_tag}) PDF with pdflatex..."
                ),
            },
        )
        compile_response = spec.compile_fn(current_latex).model_copy(
            update={"auto_repair_attempts": attempt}
        )
        current_latex = compile_response.sanitized_latex

    if result_holder is not None:
        result_holder.append(compile_response)

    compiled_payload = compile_response.model_dump()
    compiled_payload["document_type"] = target.document_type
    compiled_payload["language"] = target.language
    yield format_sse_event("compiled", compiled_payload)


def compile_with_auto_repair(
    spec: AutoRepairSpec,
    initial_latex: str,
) -> tuple[str, CompileResponse]:
    """Run compilation + automatic bounded repair synchronously and return `(latex, response)`."""
    holder: list[CompileResponse] = []
    for _ in stream_compile_with_auto_repair(spec, initial_latex, result_holder=holder):
        pass
    final_response = holder[-1]
    return (final_response.sanitized_latex, final_response)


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
            "templateUsed": req.strategy,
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
    if not professional_id:
        prof_doc = db_client.get_professional_data()
        if prof_doc is not None:
            professional_id = prof_doc.get("_id")

    metadata = build_document_record(req, professional_id, pdf_url)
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

    deploy_triggered = False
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
            deploy_triggered = github_deploy.trigger_portfolio_deploy()
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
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
