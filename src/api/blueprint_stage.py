"""
Stage 1 of the document pipeline: the blueprint, written from a job or, in a
resume's other languages, from the entries the first language chose.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from src.agents.reasoner import ReasonerAgent
from src.api.pipeline_helpers import (
    StageModels,
    StreamContext,
    build_job_description,
    prepare_llm_candidate_data,
)
from src.api.schemas import DocumentType, FinishedDocument
from src.config import Config
from src.prompts.local_prompts import (
    get_blueprint_translation_prompt,
    get_same_entries_rule,
    get_summary_update_prompt,
)
from src.utils.blueprint_composer import (
    compose_blueprint,
    summary_of,
    with_listed_achievements,
    with_listed_skills,
    with_results_first,
    without_told_achievements,
)
from src.utils.kept_entries import KEEPING_STRATEGY, shown_entries, written_parts_of
from src.utils.latex_scaffold import extract_localized_str
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import (
    ENTRY_NAMES,
    SELECTION_RECORD_RULE,
    EarlierResume,
    LeadBlueprint,
    SharedSelection,
    WrittenParts,
    check_written_parts,
    entries_by_ref,
    entry_names,
    listed_skill_ids,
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
            # The entries of an earlier resume are all kept, whatever the local budget.
            local_budget_jd=(
                ctx.req.job_description
                if provider == "ollama" and not ctx.req.keep_entries
                else None
            ),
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


def _about_text(job: BlueprintJob) -> str:
    """The profile's own summary in the job's language."""
    profile_texts = job.sanitized.get("i18n_strings")
    about = profile_texts.get("about") if isinstance(profile_texts, dict) else None
    return extract_localized_str(about, job.language)


def _ask_for_parts(job: BlueprintJob, prompt: str) -> Mapping[str, Any]:
    """The JSON of a short call that writes parts of a blueprint and chooses nothing."""
    raw_answer = job.reasoner.translate_blueprint(
        job.shield.mask_text(prompt), keep_alive=job.keep_alive
    )
    try:
        return extract_json_object(job.shield.restore_text(raw_answer))
    except ValueError:
        logger.warning("Unreadable blueprint parts: using the stored summary instead.")
        return {}


def _composed(job: BlueprintJob, lead: LeadBlueprint, written: WrittenParts) -> str:
    """The blueprint of the chosen entries in the job's language, from the database."""
    return compose_blueprint(
        lead,
        written,
        job.candidate,
        job.sanitized,
        language=job.language,
        strategy=job.strategy,
    )


def _write_same_entries(job: BlueprintJob, lead: LeadBlueprint) -> str:
    """Translate the first blueprint's summary and reasons, and take the rest from the data."""
    reference = _about_text(job)
    prompt = get_blueprint_translation_prompt(
        lead.text,
        dict(lead.titles),
        reference,
        source_language=lead.language,
        target_language=job.language,
    )
    written = check_written_parts(_ask_for_parts(job, prompt), lead, reference)
    return _composed(job, lead, written) if written.summary else ""


def _stored_entries(job: BlueprintJob) -> dict[str, tuple[str, dict[str, Any]]]:
    """The section and content of every stored entry, by its `ref`."""
    stored = with_entry_refs(job.sanitized)
    return {
        ref: (section, entry)
        for section in ENTRY_NAMES
        for ref, entry in entries_by_ref(stored, section).items()
    }


def _stored_ids(job: BlueprintJob) -> dict[str, str]:
    """The `_id` of every stored entry, by its `ref`; both are the same in every language."""
    return {ref: str(entry.get("_id") or "") for ref, (_, entry) in _stored_entries(job).items()}


def _proven_skills(job: BlueprintJob, refs: Sequence[str], summary: str) -> frozenset[str]:
    """The skills that these entries and the summary prove."""
    shown = [
        entry
        for ref, (section, entry) in _stored_entries(job).items()
        if ref in refs and section in PROVING_SECTIONS
    ]
    return proven_skill_ids(shown, job.sanitized.get("skills"), job.asked_for, summary=summary)


def _with_proven_skills(job: BlueprintJob, lead: LeadBlueprint) -> LeadBlueprint:
    """The skills the shown entries and the summary prove, whatever the model listed."""
    skill_ids = _proven_skills(job, lead.refs, summary_of(lead.text))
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


def _kept_parts(job: BlueprintJob, saved_blueprint: str, refs: Sequence[str]) -> WrittenParts:
    """What a saved blueprint of the job's language says about the entries of `refs`."""
    by_id = {entry_id: ref for ref, entry_id in _stored_ids(job).items() if ref in refs}
    return written_parts_of(saved_blueprint, job.sanitized, job.language, by_id)


def _keep_entries(job: BlueprintJob, earlier: EarlierResume, kept_text: str) -> LeadBlueprint:
    """
    The first blueprint of a run that keeps an earlier resume's entries: their texts as the
    Career Database words them now, with the saved summary, which a model corrects or
    translates when it cannot stay as it is.
    """
    kept_ids = {entry.entry_id for entry in earlier.entries}
    entries = {
        ref: (section, entry)
        for ref, (section, entry) in _stored_entries(job).items()
        if str(entry.get("_id") or "") in kept_ids
    }
    refs = tuple(entries)
    lead = LeadBlueprint(
        language=job.language,
        text="",
        refs=refs,
        titles={
            ref: " | ".join(entry_names(section, entry, job.language))
            for ref, (section, entry) in entries.items()
        },
        sections_offered=frozenset(section for section, _ in entries.values()),
    )
    saved = earlier.texts.get(job.language) or next(iter(earlier.texts.values()), "")
    if kept_text:
        written = _kept_parts(job, kept_text, refs)
    else:
        reference = _about_text(job)
        current = _composed(job, lead, WrittenParts(summary=reference))
        prompt = get_summary_update_prompt(
            summary_of(saved) or reference, current, reference, target_language=job.language
        )
        answer = {"summary": _ask_for_parts(job, prompt).get("summary")}
        summary = check_written_parts(answer, replace(lead, text=current), reference).summary
        same_language = earlier.texts.get(job.language, "")
        written = replace(_kept_parts(job, same_language, refs), summary=summary)
    # Entries that prove no stored skill leave the ones the saved resume listed.
    skill_ids = _proven_skills(job, refs, written.summary) or listed_skill_ids(
        saved, job.sanitized.get("skills"), job.language
    )
    lead = replace(lead, skill_ids=skill_ids)
    lead = without_told_achievements(
        replace(lead, text=_composed(job, lead, written)), job.candidate, job.language
    )
    return replace(lead, text=_composed(job, lead, written))


def write_blueprint(job: BlueprintJob, shared: SharedSelection | None = None) -> str:
    """
    Write a blueprint. The first resume of `shared` chooses the entries, or keeps those of
    an earlier resume, and the next ones, in other languages, keep them and their skills.
    """
    if job.document_type != "resume":
        return _choose_entries(job)
    shared = shared or SharedSelection()
    blueprint = _write_resume_blueprint(job, shared)
    if shared.lead is not None:
        shared.entry_ids = _chosen_ids(job, shared.lead)
    return blueprint


def go_on_from(job: BlueprintJob, finished: FinishedDocument, shared: SharedSelection) -> None:
    """
    Take the entries of a resume that an earlier run planned as the choice of this one. They
    are read by `_id`, or from the text when it was edited by hand since.
    """
    if shared.lead is not None:
        return
    shown = finished.entry_ids or shown_entries(finished.blueprint, job.sanitized, job.language)
    refs = [ref for ref, entry_id in _stored_ids(job).items() if entry_id in shown]
    text = f"{finished.blueprint}\n\nselection: {' '.join(refs)}" if refs else finished.blueprint
    shared.lead = read_lead_blueprint(text, job.candidate, job.sanitized, job.language)
    shared.entry_ids = _chosen_ids(job, shared.lead)


def _chosen_ids(job: BlueprintJob, lead: LeadBlueprint) -> tuple[str, ...]:
    """The `_id` of each entry shown, which only a resume that can be made again needs."""
    if job.strategy != KEEPING_STRATEGY:
        return ()
    ids = _stored_ids(job)
    return tuple(ids[ref] for ref in lead.refs if ids.get(ref))


def _write_resume_blueprint(job: BlueprintJob, shared: SharedSelection) -> str:
    kept_text = shared.kept_text(job.language)
    if shared.lead is None and shared.earlier is not None:
        shared.lead = _keep_entries(job, shared.earlier, kept_text)
        return shared.lead.text
    if shared.lead is None:
        raw_blueprint = _choose_entries(job, SELECTION_RECORD_RULE)
        lead = _one_page_choice(
            job, read_lead_blueprint(raw_blueprint, job.candidate, job.sanitized, job.language)
        )
        # Its achievements read as the other languages' do, from the database.
        text = with_listed_achievements(
            lead.text, lead.refs, job.candidate, job.sanitized, job.language
        )
        shared.lead = replace(lead, text=text)
        return shared.lead.text
    lead = shared.lead
    if kept_text:
        return _composed(job, lead, _kept_parts(job, kept_text, lead.refs))
    if lead.refs and (blueprint := _write_same_entries(job, lead)):
        return blueprint
    rewritten = strip_selection_marks(_choose_entries(job, get_same_entries_rule(lead.text)))
    return with_listed_skills(rewritten, lead.skill_ids, job.sanitized, job.language)
