"""
The Master CV in the document pipeline: written from the Career Database, without a model.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator

from src.api.pipeline_helpers import (
    StreamContext,
    StreamProgress,
    resolve_photo_for_document,
    to_strategy_schema,
)
from src.api.run_progress import RunDocument, creating_pdf, writing
from src.api.schemas import (
    BlueprintResponse,
    CompileResponse,
    DocumentType,
)
from src.api.sse import format_sse_event
from src.config import Config
from src.utils.latex_renderer import (
    build_deterministic_master_cv_blueprint,
    render_deterministic_master_cv,
)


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
    strategy_schema = to_strategy_schema(ctx.resolution)

    document = RunDocument("resume", active_language, "master_cv", from_database=True)
    yield progress.steps.begin(writing(document), document)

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
    yield progress.steps.begin(creating_pdf(document), document)
    compile_response = compile_fn(cleaned_latex)
    progress.all_succeeded = progress.all_succeeded and compile_response.success
    compiled_payload = compile_response.model_dump()
    compiled_payload["document_type"] = "resume"
    compiled_payload["language"] = active_language
    yield format_sse_event("compiled", compiled_payload)
