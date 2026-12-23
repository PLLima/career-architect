"""
Stage 1 of the document pipeline: the blueprint, written from a job or, in a
resume's other languages, from the entries the first language chose.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass, replace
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
from src.utils.blueprint_composer import (
    compose_blueprint,
    summary_of,
    with_listed_achievements,
    with_listed_skills,
    with_results_first,
    without_told_achievements,
)
from src.utils.latex_scaffold import extract_localized_str
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import (
    SELECTION_RECORD_RULE,
    LeadBlueprint,
    SharedSelection,
    check_written_parts,
    entries_by_ref,
    read_lead_blueprint,
    strip_selection_marks,
    with_entry_refs,
)
from src.utils.shown_skills import PROVING_SECTIONS, proven_skill_ids
from src.utils.structured_llm import extract_json_object

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BlueprintJob:  # pylint: disable=too-many-instance-attributes
    """
    What one blueprint is written from.

    `candidate` is the data prepared for the model (a resume's entries labelled with
    refs), `sanitized` the full data behind it and `asked_for` the job in its own words.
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
    asked_for: str = ""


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
) -> BlueprintJob:
    """Prepare one document's blueprint job from the run's context."""
    provider = Config.resolve_provider(ctx.req.provider)
    sanitized = ctx.candidate.sanitized
    strategy = ctx.resolution.strategy
    return BlueprintJob(
        reasoner=models.reasoner,
        shield=ctx.candidate.pii_shield,
        job_description=job_description,
        candidate=prepare_llm_candidate_data(
            sanitized,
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
        asked_for=f"{ctx.req.role or ''}\n{ctx.req.job_description}",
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


def _with_proven_skills(job: BlueprintJob, lead: LeadBlueprint) -> LeadBlueprint:
    """The skills the shown entries and the summary prove, whatever the model listed."""
    stored = with_entry_refs(job.sanitized)
    shown = [
        entry
        for section in PROVING_SECTIONS
        for ref, entry in entries_by_ref(stored, section).items()
        if ref in lead.refs
    ]
    skill_ids = proven_skill_ids(
        shown, job.sanitized.get("skills"), job.asked_for, summary=summary_of(lead.text)
    )
    if not skill_ids:
        return lead
    text = with_listed_skills(lead.text, skill_ids, job.sanitized, job.language)
    return replace(lead, text=text, skill_ids=skill_ids)


def _one_page_choice(job: BlueprintJob, lead: LeadBlueprint) -> LeadBlueprint:
    """
    A one-page resume lists the skills its entries prove, no achievement that one of its
    entries already tells, and those with a result first; a Master CV keeps everything.
    """
    if job.strategy == "master_cv":
        return lead
    lead = without_told_achievements(_with_proven_skills(job, lead), job.candidate, job.language)
    return with_results_first(lead, job.candidate, job.language)


def write_blueprint(job: BlueprintJob, shared: SharedSelection | None = None) -> str:
    """
    Write a blueprint. The first resume of `shared` chooses the entries and the
    next ones, in other languages, keep them and their skills.
    """
    if job.document_type != "resume":
        return _choose_entries(job)
    shared = shared or SharedSelection()
    if shared.lead is None:
        raw_blueprint = _choose_entries(job, SELECTION_RECORD_RULE)
        lead = _one_page_choice(
            job, read_lead_blueprint(raw_blueprint, job.candidate, job.sanitized, job.language)
        )
        # Its achievements read as the other languages' do, from the database.
        text = with_listed_achievements(lead.text, lead.refs, job.candidate, job.language)
        shared.lead = replace(lead, text=text)
        return shared.lead.text
    lead = shared.lead
    if lead.refs and (blueprint := _write_same_entries(job, lead)):
        return blueprint
    rewritten = strip_selection_marks(_choose_entries(job, get_same_entries_rule(lead.text)))
    return with_listed_skills(rewritten, lead.skill_ids, job.sanitized, job.language)
