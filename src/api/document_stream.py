"""
One document of a run, from its plan to its PDF, as the events the Document Studio shows.
"""

from __future__ import annotations

from collections.abc import Callable, Generator, Iterator
from dataclasses import dataclass, replace
from functools import partial

from src.api.blueprint_stage import (
    BlueprintJob,
    ShorterPlan,
    build_blueprint_context,
    build_blueprint_job,
    go_on_from,
    shorter_plans,
    take_shorter_plan,
    write_blueprint,
)
from src.api.continued_run import finished_document
from src.api.deterministic_pipeline import (
    should_use_deterministic_master_cv,
    stream_deterministic_master_cv,
)
from src.api.latex_stage import (
    AutoRepairSpec,
    RepairPolicy,
    RepairTarget,
    ShorterPage,
    Stage2RenderSpec,
    page_of_plan,
    stream_compile_with_auto_repair,
    stream_stage2_latex,
)
from src.api.pipeline_helpers import (
    StageModels,
    StreamContext,
    StreamProgress,
    build_exemplar_for_provider,
    format_verified_header_block,
    resolve_photo_for_document,
    resolve_target_languages,
    to_strategy_schema,
)
from src.api.run_progress import RunDocument, planning
from src.api.schemas import BlueprintResponse, CompileResponse, DocumentType
from src.api.sse import format_sse_event
from src.config import Config
from src.prompts.strategy_rules import is_one_page_resume
from src.utils.company_research import format_strategy_context_block
from src.utils.document_corpus import CorpusQuery


@dataclass(frozen=True)
class PageTools:
    """What turns written LaTeX into a page: its clean-up and its compiler."""

    clean: Callable[[str], str]
    compiler_for: Callable[[StreamContext, DocumentType], Callable[[str], CompileResponse]]


def _exemplar_block(ctx: StreamContext, document_type: DocumentType) -> str:
    """A saved document like this one, for a model that writes a whole text."""
    if is_one_page_resume(document_type, ctx.resolution.strategy):
        return ""
    return build_exemplar_for_provider(
        Config.resolve_provider(ctx.req.provider),
        document_type,
        ctx.resolution.resolved_language,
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


def _blueprint_event(
    ctx: StreamContext,
    progress: StreamProgress,
    document_type: DocumentType,
    blueprint: str,
    job_description: str = "",
) -> str:
    shared = progress.shared_selection
    payload = BlueprintResponse(
        professional_id=ctx.candidate.prof_id,
        blueprint=blueprint,
        resolved_role=ctx.resolved_role,
        job_description_used=job_description,
        language=ctx.resolution.resolved_language,
        strategy=ctx.resolution.strategy,
        document_type=document_type,
        strategy_resolution=to_strategy_schema(ctx.resolution),
        # A letter names entries of its resume, but does not show them.
        entry_ids=list(shared.entry_ids) if document_type == "resume" else [],
    )
    return format_sse_event("blueprint", payload.model_dump())


def _stream_blueprint(
    ctx: StreamContext,
    models: StageModels,
    progress: StreamProgress,
    document_type: DocumentType,
    strategy_sections: list[str],
) -> Generator[str, None, str]:
    """Stage 1 of a document: stream its step and its blueprint, and return the latter."""
    shared = progress.shared_selection
    language = ctx.resolution.resolved_language
    document = RunDocument(document_type, language, ctx.resolution.strategy)
    yield progress.steps.begin(
        planning(
            document,
            same_entries=document_type == "resume" and shared.lead is not None,
            kept=shared.kept_from_earlier(language),
        ),
        document,
    )
    doc_jd = build_blueprint_context(
        ctx, document_type, strategy_sections, progress.resume_blueprint
    )
    blueprint = write_blueprint(build_blueprint_job(ctx, models, document_type, doc_jd), shared)
    if document_type == "resume":
        progress.resume_blueprint = blueprint
    yield _blueprint_event(ctx, progress, document_type, blueprint, doc_jd)
    return blueprint


def _shorter_pages(
    ctx: StreamContext, models: StageModels, progress: StreamProgress, spec: Stage2RenderSpec
) -> Callable[[], Iterator[ShorterPage]] | None:
    """
    The resume that this run just planned, with less and less on its page. None when it is
    written in several languages, which all show the same entries, or when a model lays it out.
    """
    language, shared = ctx.resolution.resolved_language, progress.shared_selection
    if len(resolve_target_languages(ctx.req, language)) > 1 or page_of_plan(spec) is None:
        return None

    def use(job: BlueprintJob, plan: ShorterPlan) -> str:
        take_shorter_plan(job, plan, shared)
        progress.resume_blueprint = plan.text
        return _blueprint_event(ctx, progress, "resume", plan.text)

    def pages() -> Iterator[ShorterPage]:
        job = build_blueprint_job(ctx, models, "resume", "")
        for plan in shorter_plans(job, shared):
            latex = page_of_plan(replace(spec, plan=plan.text))
            if latex is not None:
                yield ShorterPage(latex, plan.change, partial(use, job, plan))

    return pages


def stream_document(  # pylint: disable=too-many-locals
    ctx: StreamContext,
    models: StageModels | None,
    progress: StreamProgress,
    document_type: DocumentType,
    tools: PageTools,
    *,
    is_last: bool,
) -> Iterator[str]:
    """Plan one document, write it and build its PDF, or go on from what is finished."""
    language = ctx.resolution.resolved_language
    strategy = ctx.resolution.strategy
    finished = finished_document(ctx.req, document_type, language)
    compile_fn = tools.compiler_for(ctx, document_type)
    if should_use_deterministic_master_cv(strategy, document_type):
        if finished is None or not finished.is_written:
            yield from stream_deterministic_master_cv(ctx, progress, tools.clean, compile_fn)
        return
    if models is None:
        raise RuntimeError("Stage models must be initialized for LLM pipeline runs.")

    if finished is not None and finished.blueprint.strip() and document_type == "resume":
        job = build_blueprint_job(ctx, models, document_type, "")
        go_on_from(job, finished, progress.shared_selection)
        progress.resume_blueprint = finished.blueprint
    if finished is not None and finished.is_written:
        return
    strategy_context = format_strategy_context_block(ctx.resolution, document_type=document_type)
    exemplar_block = _exemplar_block(ctx, document_type)
    if finished is not None:
        blueprint = finished.blueprint
    else:
        sections = [strategy_context, exemplar_block] if exemplar_block else [strategy_context]
        # No model lays a one-page resume out, so the last call of the run lets go of the model.
        ends_here = is_last and is_one_page_resume(document_type, strategy)
        planner = replace(models, warm_keep_alive=0) if ends_here else models
        blueprint = yield from _stream_blueprint(ctx, planner, progress, document_type, sections)

    header_block = format_verified_header_block(
        ctx.candidate.sanitized, strategy, language, document_type=document_type
    )
    letter_exemplar = exemplar_block if document_type == "cover_letter" else ""
    coder_sections = [strategy_context, header_block, letter_exemplar, blueprint]
    target = RepairTarget(
        document_type=document_type,
        language=language,
        strategy=strategy,
        profile_photo_filename=resolve_photo_for_document(
            document_type, ctx.resolution, ctx.req.profile_photo
        ),
        cultural_standard=ctx.resolution.cultural_standard,
    )
    keep_alive: float | str = 0 if is_last else models.warm_keep_alive
    written: list[str] = []
    render_spec = Stage2RenderSpec(
        provider=Config.resolve_provider(ctx.req.provider),
        coder=models.coder,
        shield=ctx.candidate.pii_shield,
        clean_fn=tools.clean,
        target=target,
        sanitized_data=ctx.candidate.sanitized,
        keep_alive=keep_alive,
        plan=blueprint,
    )
    yield from stream_stage2_latex(
        render_spec,
        "\n\n".join(filter(None, coder_sections)),
        progress.steps,
        result_holder=written,
    )
    repair_spec = AutoRepairSpec(
        coder=models.coder,
        shield=ctx.candidate.pii_shield,
        compile_fn=compile_fn,
        clean_fn=tools.clean,
        target=target,
        policy=RepairPolicy(
            keep_alive_during_repair=models.warm_keep_alive,
            keep_alive_final=keep_alive,
            max_attempts=Config.MAX_AUTO_REPAIR_ATTEMPTS,
        ),
        # A plan of an earlier run may have been edited since, and is printed as it is.
        shorter_pages=(
            None if finished else _shorter_pages(ctx, models, progress, render_spec)
        ),
    )
    holder: list[CompileResponse] = []
    yield from stream_compile_with_auto_repair(
        repair_spec, written[-1], progress.steps, result_holder=holder
    )
    if holder:
        progress.all_succeeded = progress.all_succeeded and holder[-1].success
