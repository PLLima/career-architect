"""
Deterministic JSON-to-LaTeX pipeline helpers and REST endpoint registration.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from src.api.pipeline_helpers import (
    StreamContext,
    StreamProgress,
    format_sse_event,
    resolve_photo_for_document,
    to_strategy_schema,
)
from src.api.schemas import (
    BlueprintResponse,
    CompileLatexRequest,
    CompileResponse,
    CulturalStandardType,
    DocumentType,
    LatexGenerationResponse,
    StrategyType,
)
from src.config import Config
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.latex_renderer import (
    ResumeSelectionPayload,
    build_default_generalist_selection,
    build_deterministic_master_cv_blueprint,
    render_deterministic_master_cv,
    render_resume_from_selection,
)


class DeterministicRenderRequest(BaseModel):
    """Request payload for deterministic JSON-to-LaTeX rendering."""

    strategy: StrategyType = "master_cv"
    language: Literal["en", "fr", "pt-br"] = "en"
    cultural_standard: CulturalStandardType | None = None
    profile_photo: str | None = None
    summary: str = ""
    seeking_headline: str = ""
    education_ids: list[str] = Field(default_factory=list)
    project_ids: list[str] = Field(default_factory=list)
    experience_ids: list[str] = Field(default_factory=list)
    volunteering_ids: list[str] = Field(default_factory=list)
    achievement_ids: list[str] = Field(default_factory=list)
    interest_ids: list[str] = Field(default_factory=list)
    bullet_overrides: dict[str, list[str]] = Field(default_factory=dict)
    include_github_footnote: bool = True
    compile_pdf: bool = True
    role: str = ""
    company: str = "none"
    country: str = "none"
    professional_id: str | None = None


def should_use_deterministic_master_cv(strategy: str, doc_type: DocumentType) -> bool:
    """Return True when Master CV resumes should bypass LLM calls and render directly."""
    return all(
        (
            Config.USE_DETERMINISTIC_MASTER_CV,
            strategy == "master_cv",
            doc_type == "resume",
        )
    )


def stream_deterministic_master_cv(
    ctx: StreamContext,
    progress: StreamProgress,
    clean_fn: Callable[[str], str],
    compile_fn: Callable[[str], CompileResponse],
) -> Iterator[str]:
    """Stream deterministic Master CV assembly and pdflatex compilation over SSE."""
    active_language = ctx.resolution.resolved_language
    lang_tag = active_language.upper()
    strategy_schema = to_strategy_schema(ctx.resolution)

    yield format_sse_event(
        "status",
        {
            "stage": "coder",
            "document_type": "resume",
            "language": active_language,
            "message": (
                f"Rendering Master CV ({lang_tag}) deterministically from MongoDB "
                "(0 AI tokens)..."
            ),
        },
    )

    blueprint = build_deterministic_master_cv_blueprint(
        ctx.candidate.sanitized, active_language
    )
    progress.resume_blueprint = blueprint
    blueprint_event = BlueprintResponse(
        strategy="master_cv",
        document_type="resume",
        language=active_language,
        resolved_role=ctx.resolved_role,
        job_description_used="",
        blueprint=blueprint,
        professional_id=ctx.candidate.prof_id,
        strategy_resolution=strategy_schema,
    ).model_dump()
    yield format_sse_event("blueprint", blueprint_event)

    photo_for_doc = resolve_photo_for_document(
        "resume", ctx.resolution, ctx.req.profile_photo
    )
    raw_latex = render_deterministic_master_cv(
        ctx.candidate.sanitized,
        language=active_language,
        profile_photo_filename=photo_for_doc,
    )
    cleaned_latex = clean_fn(raw_latex)
    yield format_sse_event(
        "latex",
        {
            "document_type": "resume",
            "language": active_language,
            "latex_code": cleaned_latex,
        },
    )
    yield format_sse_event(
        "status",
        {
            "stage": "compiler",
            "document_type": "resume",
            "language": active_language,
            "message": f"Compiling Master CV ({lang_tag}) PDF with pdflatex...",
        },
    )
    compile_response = compile_fn(cleaned_latex)
    progress.all_succeeded = progress.all_succeeded and compile_response.success
    compiled_payload = compile_response.model_dump()
    compiled_payload["document_type"] = "resume"
    compiled_payload["language"] = active_language
    yield format_sse_event("compiled", compiled_payload)


def render_deterministic_document(
    professional_data: dict[str, Any],
    req: DeterministicRenderRequest,
) -> str:
    """Render deterministic LaTeX from MongoDB data and a structured request."""
    resolved_strategy = (
        "generalist_online_resume" if req.strategy == "auto" else req.strategy
    )
    sanitized = sanitize_professional_data(
        professional_data, resolved_strategy, target_language=req.language
    )
    if resolved_strategy == "master_cv":
        return render_deterministic_master_cv(
            sanitized,
            language=req.language,
            profile_photo_filename=req.profile_photo,
        )

    resolved_std = req.cultural_standard or (
        "continental" if req.language in {"fr", "pt-br"} else "anglo_saxon"
    )
    has_explicit_ids = any(
        (
            req.education_ids,
            req.project_ids,
            req.experience_ids,
            req.achievement_ids,
            req.interest_ids,
            req.summary.strip(),
        )
    )
    if has_explicit_ids:
        selection = ResumeSelectionPayload(
            summary=req.summary,
            seeking_headline=req.seeking_headline,
            education_ids=tuple(req.education_ids),
            project_ids=tuple(req.project_ids),
            experience_ids=tuple(req.experience_ids),
            volunteering_ids=tuple(req.volunteering_ids),
            achievement_ids=tuple(req.achievement_ids),
            interest_ids=tuple(req.interest_ids),
            bullet_overrides={k: tuple(v) for k, v in req.bullet_overrides.items()},
            include_github_footnote=req.include_github_footnote,
        )
    else:
        selection = build_default_generalist_selection(
            sanitized, language=req.language, cultural_standard=resolved_std
        )

    return render_resume_from_selection(
        sanitized,
        selection,
        strategy=resolved_strategy,
        language=req.language,
        cultural_standard=resolved_std,
        profile_photo_filename=req.profile_photo,
    )


def register_deterministic_latex_routes(api: FastAPI, studio: Any) -> None:
    """Register `/api/latex/render-deterministic` on the FastAPI application."""

    @api.post(
        "/api/latex/render-deterministic",
        response_model=LatexGenerationResponse,
    )
    def render_deterministic(
        req: DeterministicRenderRequest,
    ) -> LatexGenerationResponse:
        db_client = studio.create_db_client()
        professional_data = db_client.get_professional_data(req.professional_id)
        if not professional_data:
            raise HTTPException(
                status_code=404, detail="No professional data found in MongoDB."
            )
        latex_code = render_deterministic_document(professional_data, req)
        compile_resp: CompileResponse | None = None
        if req.compile_pdf:
            compiled = studio.compile_latex(
                CompileLatexRequest(
                    latex_code=latex_code,
                    document_type="resume",
                    language=req.language,
                    strategy=req.strategy,
                    role=req.role or (
                        "master-cv"
                        if req.strategy == "master_cv"
                        else "generalist-online-resume"
                    ),
                    company=req.company,
                    country=req.country,
                ),
                professional_data=professional_data,
            )
            compile_resp = compiled
            latex_code = compiled.sanitized_latex
        return LatexGenerationResponse(
            latex_code=latex_code,
            compile_result=compile_resp,
        )
