"""
Stage 1 of the document pipeline: the blueprint of a document.

A model writes the one of a cover letter. For a one-page resume it only chooses the entries
and writes a summary: the blueprint itself comes from the Career Database, and in the
resume's other languages it shows the entries the first language chose.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from src.agents.reasoner import ReasonerAgent
from src.api.pipeline_helpers import (
    StageModels,
    StreamContext,
    build_job_description,
    prepare_llm_candidate_data,
    takes_earlier_entries,
)
from src.api.schemas import DocumentType, FinishedDocument
from src.config import Config
from src.prompts.entry_choice_prompt import (
    ASK_AGAIN_RULE,
    get_same_entries_rule,
    get_starting_entries_prompt,
    get_track_record_rule,
)
from src.prompts.local_prompts import (
    get_blueprint_translation_prompt,
    get_summary_update_prompt,
)
from src.prompts.strategy_rules import (
    CulturalStandard,
    is_one_page_resume,
    page_budget,
    resolve_cultural_standard,
)
from src.utils.content_fit import shorter_choices, what_changed
from src.utils.entry_choice import (
    NOTHING_TO_SHOW,
    UNREADABLE_ANSWER,
    EntryChoiceError,
    EntryOffer,
)
from src.utils.entry_refs import ENTRY_NAMES, entries_by_ref, with_entry_refs
from src.utils.kept_entries import facts_of, shown_entries, written_choice
from src.utils.latex_scaffold import extract_localized_str
from src.utils.pii_shield import PIIShield
from src.utils.plan_text import summary_of, with_stored_achievements
from src.utils.resume_content import (
    ResumeChoice,
    ResumeContent,
    build_resume_content,
    section_order,
    words_on_page,
)
from src.utils.resume_plan import read_plan, write_plan
from src.utils.shared_selection import (
    EarlierResume,
    KeptEntry,
    LeadBlueprint,
    SavedPlan,
    SharedSelection,
    translated_choice,
    written_text,
)
from src.utils.shown_achievements import with_results_first, without_told
from src.utils.shown_skills import PROVING_SECTIONS, listed_skill_ids, proven_skill_ids
from src.utils.structured_llm import extract_json_object
from src.utils.summary_facts import FactSources
from src.utils.track_record import TrackRecord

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
    cultural_standard: str | None = None
    track_record: TrackRecord = field(default_factory=TrackRecord)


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
            local_budget_jd=(
                ctx.req.job_description
                if provider == "ollama" and not takes_earlier_entries(ctx.req, document_type)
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
        cultural_standard=ctx.resolution.cultural_standard,
        track_record=ctx.track_record,
    )


def _ask_reasoner(job: BlueprintJob, extra_rule: str = "") -> str:
    """Run the Reasoner; contact data is masked on the way out and restored in the answer."""
    context = f"{job.job_description}\n\n{extra_rule}" if extra_rule else job.job_description
    raw_answer = job.reasoner.analyze_and_filter(
        job_description=job.shield.mask_text(context),
        professional_data=job.shield.mask_data(job.candidate),
        strategy=job.strategy,
        document_type=job.document_type,
        target_language=job.language,
        keep_alive=job.keep_alive,
        cultural_standard=job.cultural_standard,
    )
    return job.shield.restore_text(raw_answer)


def _ask_briefly(job: BlueprintJob, prompt: str) -> str:
    """The answer to a short call that writes parts of a blueprint and chooses nothing."""
    raw_answer = job.reasoner.translate_blueprint(
        job.shield.mask_text(prompt), keep_alive=job.keep_alive
    )
    return job.shield.restore_text(raw_answer)


def _ask_for_parts(job: BlueprintJob, prompt: str) -> Mapping[str, Any]:
    """The JSON of such an answer."""
    try:
        return extract_json_object(_ask_briefly(job, prompt))
    except ValueError:
        logger.warning("Unreadable blueprint parts: using the stored summary instead.")
        return {}


def _about_text(job: BlueprintJob) -> str:
    """The profile's own summary in the job's language."""
    profile_texts = job.sanitized.get("i18n_strings")
    about = profile_texts.get("about") if isinstance(profile_texts, dict) else None
    return extract_localized_str(about, job.language)


def _standard(job: BlueprintJob) -> CulturalStandard:
    """The conventions that the page follows."""
    return resolve_cultural_standard(job.cultural_standard, job.strategy, job.language)


def _content(job: BlueprintJob, choice: ResumeChoice) -> ResumeContent:
    """What the resume says, in the Career Database's own words."""
    return build_resume_content(
        job.sanitized,
        choice,
        language=job.language,
        strategy=job.strategy,
        cultural_standard=_standard(job),
    )


def _lead(job: BlueprintJob, choice: ResumeChoice) -> LeadBlueprint:
    return LeadBlueprint(job.language, write_plan(_content(job, choice)), choice)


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


def _with_proven_skills(
    job: BlueprintJob, choice: ResumeChoice, listed_before: str = ""
) -> ResumeChoice:
    """
    The skills that the entries and the summary prove; when they prove none, those that the
    plan of an earlier resume lists.
    """
    skills = job.sanitized.get("skills")
    shown = [
        entry
        for ref, (section, entry) in _stored_entries(job).items()
        if ref in choice.refs and section in PROVING_SECTIONS
    ]
    proven = proven_skill_ids(shown, skills, job.asked_for, summary=choice.summary)
    return replace(
        choice, skill_ids=proven or listed_skill_ids(listed_before, skills, job.language)
    )


def _with_new_achievements(
    job: BlueprintJob, choice: ResumeChoice, *, keeps_entries: bool = False
) -> ResumeChoice:
    """
    No achievement that the page tells elsewhere, and those with a result first, unless the
    resume keeps the entries it had.
    """
    offered = entries_by_ref(job.candidate, "achievements")
    others = [ref for ref in choice.refs if ref not in offered]
    page = words_on_page(_content(job, replace(choice, refs=tuple(others))))
    listed = without_told(
        [ref for ref in choice.refs if ref in offered], offered, page, job.language
    )
    if not keeps_entries:
        listed = with_results_first(listed, offered, page, job.language)
    return replace(choice, refs=(*others, *listed))


def _readable(job: BlueprintJob, choice: ResumeChoice) -> ResumeChoice:
    """
    The choice, with the stored summary instead of one that the plan could not hold as it is.
    Python would then not know the plan it wrote, and a model would have to lay it out.
    """
    content = _content(job, choice)
    has_work = content.section("projects").entries or content.section("experiences").entries
    plan = read_plan(write_plan(content), strategy=job.strategy, language=job.language)
    return choice if plan == content or not has_work else replace(choice, summary=_about_text(job))


def _track_record_rule(job: BlueprintJob) -> str:
    """How often the entries offered now were on earlier resumes that got further."""
    ids = _stored_ids(job)
    offered = [ref for section in ENTRY_NAMES for ref in entries_by_ref(job.candidate, section)]
    shown = {ref: job.track_record.shown.get(ids.get(ref, ""), 0) for ref in offered}
    return get_track_record_rule(job.track_record.resumes, shown)


def _offer(job: BlueprintJob, standard: CulturalStandard) -> EntryOffer:
    """What the model can answer with, and what its texts may be taken from."""
    return EntryOffer(
        candidate=job.candidate,
        stored=with_entry_refs(job.sanitized),
        budget=page_budget(job.strategy, standard),
        sources=FactSources(facts_of(job.sanitized), job.job_description, job.language),
        about=_about_text(job),
        has_headline=job.strategy == "networking_resume",
    )


def _choose_entries(job: BlueprintJob, extra_rule: str = "") -> ResumeChoice:
    """Ask for the entries and the summary, once more when the answer names no entry."""
    if not any(entries_by_ref(job.candidate, section) for section in ENTRY_NAMES):
        raise EntryChoiceError(NOTHING_TO_SHOW)
    offer = _offer(job, _standard(job))
    choice = offer.read(_ask_reasoner(job, extra_rule))
    if choice is None:
        logger.warning("The answer names no entry of the Career Database: asking once more.")
        again = "\n\n".join(filter(None, [extra_rule, ASK_AGAIN_RULE]))
        choice = offer.read(_ask_reasoner(job, again))
    if choice is None:
        raise EntryChoiceError(UNREADABLE_ANSWER)
    return _with_new_achievements(job, _with_proven_skills(job, _readable(job, choice)))


def _kept_choice(job: BlueprintJob, saved: SavedPlan, refs: Sequence[str]) -> ResumeChoice:
    """What a saved blueprint of the job's language says about the entries of `refs`."""
    by_id = {entry_id: ref for ref, entry_id in _stored_ids(job).items() if ref in refs}
    return replace(written_choice(saved, job.sanitized, job.language, by_id), refs=tuple(refs))


def _keep_entries(
    job: BlueprintJob, earlier: EarlierResume, kept_plan: SavedPlan | None
) -> LeadBlueprint:
    """
    The first blueprint of a run that keeps an earlier resume's entries: their texts as the
    Career Database words them now, with the saved summary, which a model corrects or
    translates when it cannot stay as it is.
    """
    kept_ids = {entry.entry_id for entry in earlier.entries}
    refs = tuple(ref for ref, entry_id in _stored_ids(job).items() if entry_id in kept_ids)
    own = earlier.plans.get(job.language, SavedPlan())
    saved = own.text or next((plan.text for plan in earlier.plans.values()), "")
    if kept_plan:
        choice = _kept_choice(job, kept_plan, refs)
    else:
        about = _about_text(job)
        current = write_plan(_content(job, ResumeChoice(refs, summary=about)))
        prompt = get_summary_update_prompt(
            summary_of(saved) or about, current, about, target_language=job.language
        )
        answer = _ask_for_parts(job, prompt)
        choice = replace(
            _kept_choice(job, own, refs),
            summary=written_text(answer.get("summary"), f"{current}\n{about}") or about,
        )
    choice = _with_proven_skills(job, choice, saved)
    return _lead(job, _with_new_achievements(job, choice, keeps_entries=True))


def _start_from(job: BlueprintJob, starting_ids: frozenset[str]) -> LeadBlueprint:
    """
    The blueprint of a resume that shows the entries of one for another position, as the
    Career Database words them now. A short call writes its summary, and says which of its
    projects and experiences answer this position most directly.
    """
    standard = _standard(job)
    sections = section_order(job.strategy, standard)
    kept = [
        ref
        for ref, (section, entry) in _stored_entries(job).items()
        if section in sections and str(entry.get("_id")) in starting_ids
    ]
    prompt = get_starting_entries_prompt(
        job.job_description,
        job.candidate,
        kept,
        strategy=job.strategy,
        target_language=job.language,
        cultural_standard=standard,
    )
    choice = _readable(job, _offer(job, standard).read_kept(_ask_briefly(job, prompt), kept))
    choice = _with_proven_skills(job, choice)
    return _lead(job, _with_new_achievements(job, choice, keeps_entries=True))


def _write_same_entries(job: BlueprintJob, lead: LeadBlueprint) -> str:
    """Translate the first blueprint's summary and reasons, and take the rest from the data."""
    about = _about_text(job)
    prompt = get_blueprint_translation_prompt(
        lead.choice.summary,
        lead.choice.reasons,
        about,
        source_language=lead.language,
        target_language=job.language,
    )
    choice = translated_choice(_ask_for_parts(job, prompt), lead.choice, about)
    return write_plan(_content(job, choice)) if choice.summary else ""


def _choose_first(job: BlueprintJob, extra_rule: str = "") -> LeadBlueprint:
    """The blueprint of a run's first language: a model chooses, or writes the whole Master CV."""
    if is_one_page_resume(job.document_type, job.strategy):
        return _lead(job, _choose_entries(job, extra_rule or _track_record_rule(job)))
    raw_text = _ask_reasoner(job, extra_rule)
    text = with_stored_achievements(raw_text, job.sanitized, job.language)
    choice = _kept_choice(job, SavedPlan(text), tuple(_stored_entries(job)))
    return LeadBlueprint(job.language, text, choice)


def write_blueprint(job: BlueprintJob, shared: SharedSelection | None = None) -> str:
    """
    Write a blueprint. The first resume of `shared` chooses the entries, or takes those of an
    earlier resume, and the next ones, in other languages, keep them and their skills.
    """
    if job.document_type != "resume":
        return _ask_reasoner(job)
    shared = shared or SharedSelection()
    kept_plan = shared.kept_plan(job.language)
    if shared.lead is None:
        if shared.earlier:
            shared.lead = _keep_entries(job, shared.earlier, kept_plan)
        elif shared.starting_ids:
            shared.lead = _start_from(job, shared.starting_ids)
        else:
            shared.lead = _choose_first(job)
        blueprint = shared.lead.text
    elif kept_plan:
        kept = _kept_choice(job, kept_plan, shared.lead.choice.refs)
        kept = replace(kept, skill_ids=shared.lead.choice.skill_ids)
        blueprint = write_plan(_content(job, kept))
    else:
        has_entries = bool(shared.lead.choice.refs)
        blueprint = _write_same_entries(job, shared.lead) if has_entries else ""
        if not blueprint:
            blueprint = _choose_first(job, get_same_entries_rule(shared.lead.text)).text
    shared.entry_ids = _chosen_ids(job, shared.lead.choice)
    return blueprint


@dataclass(frozen=True)
class ShorterPlan:
    """The plan of a resume that says less, and what it does without."""

    choice: ResumeChoice
    text: str
    change: str


def shorter_plans(job: BlueprintJob, shared: SharedSelection) -> Iterator[ShorterPlan]:
    """
    The plan that `shared` just chose, with less and less in it. There is none for a resume
    that keeps the entries of an earlier one, because the user asked for exactly those.
    """
    if shared.lead is None or shared.earlier is not None:
        return
    chosen = shared.lead.choice
    full = _content(job, chosen)
    brief = _content(job, replace(chosen, target_matches=frozenset()))
    for shorter in shorter_choices(chosen, full, brief):
        # A skill that only a left-out entry proved goes with it.
        skill_ids = _with_proven_skills(job, shorter).skill_ids or chosen.skill_ids
        choice = replace(shorter, skill_ids=skill_ids)
        content = _content(job, choice)
        yield ShorterPlan(choice, write_plan(content), what_changed(full, content))


def take_shorter_plan(job: BlueprintJob, plan: ShorterPlan, shared: SharedSelection) -> None:
    """Make a shorter plan the choice of the run, as the letter and a saved resume need it."""
    shared.lead = LeadBlueprint(job.language, plan.text, plan.choice)
    shared.entry_ids = _chosen_ids(job, plan.choice)


def _shown_then(job: BlueprintJob, finished: FinishedDocument) -> tuple[KeptEntry, ...]:
    """
    The entries of a document that an earlier run planned. Their names of then are not known,
    and when one was deleted since, neither is its section: none is given then.
    """
    entries = tuple(
        KeptEntry(entry_id, section, "")
        for section, entry in _stored_entries(job).values()
        if (entry_id := str(entry.get("_id") or "")) in finished.entry_ids
    )
    return entries if len(entries) == len(set(finished.entry_ids)) else ()


def go_on_from(job: BlueprintJob, finished: FinishedDocument, shared: SharedSelection) -> None:
    """
    Take the entries of a resume that an earlier run planned as the choice of this one. They
    are read by `_id`, or from the text when it was edited by hand since.
    """
    if shared.lead is not None:
        return
    text = finished.blueprint
    shown = finished.entry_ids or shown_entries(text, job.sanitized, job.language)
    refs = [ref for ref, entry_id in _stored_ids(job).items() if entry_id in shown]
    if any(ref.startswith(("proj-", "exp-")) for ref in refs):
        choice = _kept_choice(job, SavedPlan(text, _shown_then(job, finished)), refs)
        skill_ids = listed_skill_ids(text, job.sanitized.get("skills"), job.language)
        shared.lead = LeadBlueprint(job.language, text, replace(choice, skill_ids=skill_ids))
    else:
        shared.lead = LeadBlueprint(job.language, text)
    shared.entry_ids = _chosen_ids(job, shared.lead.choice)


def _chosen_ids(job: BlueprintJob, choice: ResumeChoice) -> tuple[str, ...]:
    """The `_id` of each entry that a one-page resume shows; a Master CV shows them all."""
    if not is_one_page_resume(job.document_type, job.strategy):
        return ()
    ids = _stored_ids(job).items()
    return tuple(entry_id for ref, entry_id in ids if entry_id and ref in choice.refs)
