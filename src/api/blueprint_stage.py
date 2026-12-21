"""
Stage 1 of the document pipeline: the blueprint, written from a job or, in a
resume's other languages, from the entries the first language chose.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from src.agents.reasoner import ReasonerAgent
from src.api.pipeline_helpers import (
    StageModels,
    StreamContext,
    build_job_description,
    prepare_llm_candidate_data,
)
from src.api.schemas import DocumentType
from src.config import Config
from src.prompts.local_prompts import (
    get_blueprint_translation_prompt,
    get_same_entries_rule,
)
from src.utils.blueprint_composer import compose_blueprint
from src.utils.latex_scaffold import extract_localized_str
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import (
    SELECTION_RECORD_RULE,
    LeadBlueprint,
    SharedSelection,
    check_written_parts,
    read_lead_blueprint,
    strip_selection_marks,
    with_entry_refs,
)
from src.utils.structured_llm import extract_json_object

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BlueprintJob:  # pylint: disable=too-many-instance-attributes
    """
    What one blueprint is written from.

    `candidate` is the data prepared for the model (labelled with refs when the
    choice is shared between languages) and `sanitized` the full data behind it.
    """

    reasoner: ReasonerAgent
    shield: PIIShield
    job_description: str
    candidate: dict[str, Any]
    sanitized: dict[str, Any]
    strategy: str
    document_type: str
    language: str
    keep_alive: float | str | None = 0


def build_blueprint_context(
    ctx: StreamContext,
    document_type: DocumentType,
    strategy_sections: Sequence[str],
    resume_blueprint: str,
) -> str:
    """The job and strategy a blueprint answers to; a letter also gets the resume's facts."""
    context = build_job_description(
        ctx.resolved_role,
        ctx.req.company,
        ctx.req.country,
        ctx.req.job_description,
        strategy_context="\n\n".join(strategy_sections),
    )
    if document_type != "cover_letter" or not resume_blueprint:
        return context
    return (
        f"{context}\n\n"
        "Reference Resume Blueprint (do NOT copy its resume structure — use "
        "strictly to keep project names, dates, and metrics consistent in "
        "your Cover Letter narrative):\n"
        f"{resume_blueprint}"
    )


def build_blueprint_job(
    ctx: StreamContext,
    models: StageModels,
    document_type: DocumentType,
    job_description: str,
    *,
    share_entries: bool,
) -> BlueprintJob:
    """Prepare one document's blueprint job, its entries labelled when languages share them."""
    provider = Config.resolve_provider(ctx.req.provider)
    sanitized = ctx.candidate.sanitized
    strategy = ctx.resolution.strategy
    return BlueprintJob(
        reasoner=models.reasoner,
        shield=ctx.candidate.pii_shield,
        job_description=job_description,
        candidate=prepare_llm_candidate_data(
            with_entry_refs(sanitized) if share_entries else sanitized,
            strategy,
            document_type,
            cultural_standard=ctx.resolution.cultural_standard,
            local_budget_jd=ctx.req.job_description if provider == "ollama" else None,
            collapse_coursework_end_date=provider == "gemini" and ctx.req.gemini_tier == "free",
        ),
        sanitized=sanitized,
        strategy=strategy,
        document_type=document_type,
        language=ctx.resolution.resolved_language,
        keep_alive=models.warm_keep_alive,
    )


def _choose_entries(job: BlueprintJob, extra_rule: str = "") -> str:
    """Run the Reasoner; contact data is masked on the way out and restored in the answer."""
    context = f"{job.job_description}\n\n{extra_rule}" if extra_rule else job.job_description
    raw_blueprint = job.reasoner.analyze_and_filter(
        job_description=job.shield.mask_text(context),
        professional_data=job.shield.mask_data(job.candidate),
        strategy=job.strategy,
        document_type=job.document_type,
        target_language=job.language,
        keep_alive=job.keep_alive,
    )
    return job.shield.restore_text(raw_blueprint)


def _write_same_entries(job: BlueprintJob, lead: LeadBlueprint) -> str:
    """Translate the first blueprint's summary and reasons, and take the rest from the data."""
    profile_texts = job.sanitized.get("i18n_strings")
    about = profile_texts.get("about") if isinstance(profile_texts, dict) else None
    reference = extract_localized_str(about, job.language)
    prompt = get_blueprint_translation_prompt(
        lead.text,
        dict(lead.titles),
        reference,
        source_language=lead.language,
        target_language=job.language,
    )
    raw_answer = job.reasoner.translate_blueprint(
        job.shield.mask_text(prompt), keep_alive=job.keep_alive
    )
    try:
        answer = extract_json_object(job.shield.restore_text(raw_answer))
    except ValueError:
        logger.warning("Unreadable blueprint translation: using the stored summary instead.")
        answer = {}
    written = check_written_parts(answer, lead, reference)
    if not written.summary:
        return ""
    return compose_blueprint(
        lead,
        written,
        job.candidate,
        job.sanitized,
        language=job.language,
        strategy=job.strategy,
    )


def write_blueprint(job: BlueprintJob, shared: SharedSelection | None = None) -> str:
    """
    Write a blueprint. With `shared`, the first one chooses the entries and the
    next ones, in other languages, keep them.
    """
    if shared is None:
        return _choose_entries(job)
    if shared.lead is None:
        shared.lead = read_lead_blueprint(
            _choose_entries(job, SELECTION_RECORD_RULE), job.candidate, job.sanitized, job.language
        )
        return shared.lead.text
    blueprint = _write_same_entries(job, shared.lead) if shared.lead.refs else ""
    return blueprint or strip_selection_marks(
        _choose_entries(job, get_same_entries_rule(shared.lead.text))
    )
