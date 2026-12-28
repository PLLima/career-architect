"""
Multimodal Career Intake assistant.

Transforms freeform notes, pasted screenshots/certificates, and uploaded PDF,
Markdown/text, or source-code files into schema-validated, trilingual (`en`, `fr`, `pt-br`)
Career Database drafts ready for human review and MongoDB commit. One request can
yield several entries, e.g. an award-winning project drafts both a `projects` and
an `achievements` entry.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal, cast

from bson.objectid import ObjectId
from pydantic import ValidationError

from src.agents.base import BaseAgent
from src.api.profile_schemas import (
    EMBEDDED_SECTION_NAMES,
    ProfileSectionCounts,
    ProfileSectionName,
    validate_draft_item,
    validate_section_item_payload,
)
from src.config import Config
from src.db.entry_similarity import entry_label, find_similar_entries
from src.db.professional_crud import ProfessionalRepository
from src.utils.attached_files import extract_text_from_uploaded_file
from src.utils.entry_checks import LANGUAGES, read_language, read_month
from src.utils.intake_changes import (
    PROFILE_CHARS,
    ChangeRequest,
    current_core_texts,
    format_stored_context,
    merge_update,
    split_change_requests,
)
from src.utils.intake_prompt import (
    CONTEXT_CHARS,
    CORE_FIELDS,
    CORE_TARGET,
    IMPLIED_TARGETS,
    INTAKE_TARGETS,
    MAX_INTAKE_DRAFTS,
    MAX_STAR_GAPS,
    STAR_OPTIONAL_SECTIONS,
    STAR_REQUIRED_SECTIONS,
    IntakeTargetName,
    build_intake_prompt,
)
from src.utils.jd_image_extractor import (
    MAX_IMAGES_PER_REQUEST,
    decode_and_validate_image,
    extract_text_with_tesseract,
)
from src.utils.link_sources import KnownLinks, with_known_link
from src.utils.skill_sorter import is_soft_skill_category
from src.utils.structured_llm import ask_for_json, extract_json_object

MAX_INTAKE_FILES = 5
NOTHING_DRAFTED_MESSAGE = (
    "Nothing to add or change was found in your request. If you expected a change, name the "
    "entry and what should be different."
)
# What a model writes as the end of something that goes on.
_ONGOING = {"present", "ongoing", "current", "now", "null", "none"}
# How much of a date that is none is shown in its field.
MAX_WRONG_DATE_CHARS = 40
# Markdown inline code (`pdflatex`) is not part of the Career Database
# notation (*bold*, **italic**), so the backticks are dropped from drafts.
_INLINE_CODE_RE = re.compile(r"`+([^`]*)`+")


# A record: each field is one part of a draft that the review shows.
@dataclass(frozen=True)
class IntakeEntryDraft:  # pylint: disable=too-many-instance-attributes
    """
    One schema-validated entry drafted by the Career Intake assistant; section
    `profileCore` holds the profile's `tagline` and `about`.
    """

    # The API lists these fields itself, so that it never sends one that was only added here.
    # pylint: disable=duplicate-code

    section: IntakeTargetName
    item: dict[str, Any]
    matched_skill_ids: list[str]
    suggested_new_skills: list[dict[str, Any]]
    rationale: str
    # Follow-up questions for missing STAR details (mainly measurable results).
    star_gaps: list[str]
    # "update"/"delete" change the stored entry `item_id` (labelled `item_label`);
    # an update's `item` is the stored entry with the requested changes.
    action: Literal["create", "update", "delete"] = "create"
    item_id: str | None = None
    item_label: str = ""
    # Suggested on the assistant's own initiative (see `IMPLIED_TARGETS`).
    implied: bool = False
    # A link the assistant wrote that neither the input nor the profile names.
    left_out_link: str = ""


@dataclass(frozen=True)
class IntakeDraftResult:
    """Validated trilingual drafts produced by the Multimodal Career Intake assistant."""

    entries: list[IntakeEntryDraft]
    provider_used: str
    model_used: str
    extracted_attachments_count: int
    # The assistant's reply: what it drafted, or why nothing needs changing.
    message: str = ""


@dataclass(frozen=True)
class IntakeCommitResult:
    """Outcome of committing an approved Career Intake draft to MongoDB."""

    section: ProfileSectionName
    item_id: str
    item: dict[str, Any]
    created_skill_ids: list[str]
    profile: dict[str, Any]
    counts: ProfileSectionCounts
    # True when an existing entry (`item_id`) was updated instead of added.
    updated: bool = False


def _drafted_month(raw: Any) -> str:
    """
    A date as the assistant wrote it, or "" when it gave none. Nothing is made up: the month
    of a year alone is asked for in the form, like a date that is missing.
    """
    return read_month(str(raw or ""))[:MAX_WRONG_DATE_CHARS]


def _clean_draft_text(value: Any) -> str:
    """Trim drafted text and unwrap Markdown inline code the notation lacks."""
    return _INLINE_CODE_RE.sub(r"\1", str(value)).strip()


def _language_texts(raw: Any) -> dict[str, Any]:
    """The texts by language, also when the assistant gave only one text for all of them."""
    texts: dict[str, Any] = {}
    for key, value in (raw if isinstance(raw, Mapping) else {"en": raw}).items():
        try:
            code = read_language(key)
        except ValueError:
            continue
        texts[code] = texts.get(code) or value
    return texts


def _fill_localized_str(raw: Any, fallback: str = "") -> dict[str, str]:
    texts = {
        locale: _clean_draft_text(value)
        for locale, value in _language_texts(raw).items()
        if isinstance(value, str | int | float)
    }
    seed = next((text for text in texts.values() if text), fallback)
    return {locale: texts.get(locale) or seed for locale in LANGUAGES}


def _fill_localized_list(raw: Any) -> dict[str, list[str]]:
    texts: dict[str, list[str]] = {}
    for locale, value in _language_texts(raw).items():
        lines = value if isinstance(value, list) else [value]
        bullets = [_clean_draft_text(line) for line in lines if isinstance(line, str)]
        texts[locale] = [bullet for bullet in bullets if bullet]
    seed = next((bullets for bullets in texts.values() if bullets), [])
    return {locale: texts.get(locale) or list(seed) for locale in LANGUAGES}


def _normalize_timeline(raw: Any, *, include_coursework: bool = False) -> dict[str, Any]:
    dates = raw if isinstance(raw, Mapping) else {}
    end = dates.get("endDate", "")
    is_ongoing = end is None or str(end).strip().lower() in _ONGOING
    timeline: dict[str, Any] = {
        "startDate": _drafted_month(dates.get("startDate")),
        "endDate": None if is_ongoing else _drafted_month(end),
    }
    if include_coursework:
        timeline["courseworkEndDate"] = _drafted_month(dates.get("courseworkEndDate")) or None
    return timeline


def _normalize_section_payload(
    section: ProfileSectionName,
    raw_item: Mapping[str, Any],
    valid_skill_ids: set[str],
    matched_skill_ids: Sequence[str],
) -> dict[str, Any]:
    """
    The drafted entry in the shape its form needs. What the assistant left out or got wrong
    is not filled in: the form asks for it before the entry can be saved.
    """
    item = dict(raw_item)

    if section in {"projects", "experiences", "volunteering"}:
        item["timeline"] = _normalize_timeline(item.get("timeline"))
    elif section == "education":
        item["timeline"] = _normalize_timeline(
            item.get("timeline"), include_coursework=True
        )
    elif section == "achievements":
        dates = item.get("dateIssued")
        months = [_drafted_month(date) for date in (dates if isinstance(dates, list) else [dates])]
        item["dateIssued"] = [month for month in months if month]

    localized_str_fields: dict[ProfileSectionName, tuple[str, ...]] = {
        "projects": ("name", "briefDescription"),
        "experiences": ("title", "company", "location", "briefDescription"),
        "education": (
            "degree",
            "institution",
            "country",
            "briefDescription",
            "resumeDescription",
        ),
        "achievements": ("event", "eventType", "awardOrRole", "issuer"),
        "volunteering": ("roleTitle", "organization", "location", "briefDescription"),
        "languages": ("language", "level"),
        "interests": ("title", "description"),
        "focusAreas": ("title", "description"),
        "skills": ("name",),
    }
    localized_list_fields: dict[ProfileSectionName, tuple[str, ...]] = {
        "projects": ("detailedDescription",),
        "experiences": ("detailedDescription",),
        "education": ("highlights", "detailedDescription"),
        "volunteering": ("detailedDescription",),
    }

    for field in localized_str_fields.get(section, ()):
        item[field] = _fill_localized_str(item.get(field))

    for field in localized_list_fields.get(section, ()):
        item[field] = _fill_localized_list(item.get(field))

    if section == "skills":
        is_soft = is_soft_skill_category(item.get("category"))
        item["category"] = "soft_skill" if is_soft else "hard_skill"
        # Without a group, the form asks for one.
        item["subCategory"] = str(item.get("subCategory") or "").strip()

    if section in {"projects", "experiences"}:
        refs = item.get("techStackRefs")
        linked = [*(refs if isinstance(refs, list) else []), *matched_skill_ids]
        item["techStackRefs"] = _matched_skill_ids(linked, valid_skill_ids)

    if not isinstance(item.get("metadata"), Mapping):
        item.pop("metadata", None)
    elif section == "achievements":
        meta = dict(item["metadata"])
        meta["displayTitle"] = _fill_localized_str(
            meta.get("displayTitle"),
            fallback=item["event"].get("en", ""),
        )
        meta["linkText"] = _fill_localized_str(meta.get("linkText"))
        if meta.get("outcome") not in {"result", "participation"}:
            meta["outcome"] = ""
        item["metadata"] = meta

    return validate_draft_item(section, item)


def _normalize_suggested_skills(
    raw_suggestions: Any,
    existing_skills: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    if not isinstance(raw_suggestions, list):
        return []

    existing_names: set[str] = set()
    for skill in existing_skills:
        name_map = skill.get("name")
        if isinstance(name_map, Mapping):
            for val in name_map.values():
                if val:
                    existing_names.add(str(val).strip().lower())

    normalized: list[dict[str, Any]] = []
    seen_new: set[str] = set()
    for entry in raw_suggestions:
        if not isinstance(entry, Mapping):
            continue
        raw_name = entry.get("name")
        name_dict = _fill_localized_str(raw_name)
        en_key = name_dict.get("en", "").strip().lower()
        if not en_key or en_key in existing_names or en_key in seen_new:
            continue
        raw_sub = str(entry.get("subCategory") or "Tools & Environments").strip()
        is_soft = is_soft_skill_category(entry.get("category"))
        candidate_payload: dict[str, Any] = {
            "category": "soft_skill" if is_soft else "hard_skill",
            "subCategory": raw_sub or "Tools & Environments",
            "name": name_dict,
            "metadata": {"displayOrder": 50},
            "proficiencyLevel": entry.get("proficiencyLevel"),
        }
        try:
            # No form shows a suggested skill, so it has to be right as it is.
            draft = validate_draft_item("skills", candidate_payload)
            validated = validate_section_item_payload("skills", draft)
        except ValidationError:
            continue
        seen_new.add(en_key)
        normalized.append(validated)
    return normalized


def _normalize_star_gaps(raw: Any) -> list[str]:
    """Keep up to MAX_STAR_GAPS distinct, non-empty follow-up questions."""
    if isinstance(raw, str):
        raw = [raw]
    if not isinstance(raw, list):
        return []
    gaps: list[str] = []
    seen: set[str] = set()
    for entry in raw:
        question = _clean_draft_text(entry) if isinstance(entry, str) else ""
        if question and question.lower() not in seen:
            seen.add(question.lower())
            gaps.append(question)
    return gaps[:MAX_STAR_GAPS]


def _raw_entries(parsed: Mapping[str, Any], limit: int) -> list[Mapping[str, Any]]:
    """
    The output's answers: new entries with an `item`, and updates or deletes of
    stored entries. A single top-level `item` (older shape) is one entry. None
    at all is fine only when the output says so (a review that changes nothing).
    """
    raw = parsed.get("entries")
    if isinstance(raw, list):
        entries = [entry for entry in raw if isinstance(entry, Mapping)]
    elif isinstance(parsed.get("item"), Mapping):
        entries = [parsed]
    else:
        entries = []
    entries = [
        entry
        for entry in entries
        if isinstance(entry.get("item"), Mapping) or entry.get("action") == "delete"
    ]
    if not entries and raw != [] and not _answer_text(parsed):
        raise ValueError("Intake assistant JSON is missing the 'item' object.")
    return entries[:limit]


def _answer_text(parsed: Mapping[str, Any]) -> str:
    answer = parsed.get("answer")
    return _clean_draft_text(answer) if isinstance(answer, str) else ""


def _is_implied(answer: Mapping[str, Any], target_sections: Sequence[IntakeTargetName]) -> bool:
    """Whether the assistant added this answer itself, outside the chosen sections."""
    addable = [sec for sec in IMPLIED_TARGETS if sec not in target_sections]
    return answer.get("implied") is True and str(answer.get("section")).strip() in addable


def _drop_stored_awards(
    drafts: Sequence[IntakeEntryDraft], profile: Mapping[str, Any]
) -> list[IntakeEntryDraft]:
    """Without the implied new achievements the profile already has."""
    awards = profile.get("achievements")
    stored = awards if isinstance(awards, list) else []

    def already_stored(draft: IntakeEntryDraft) -> bool:
        if not draft.implied or draft.action != "create":
            return False
        return bool(find_similar_entries("achievements", draft.item, stored))

    return [draft for draft in drafts if not already_stored(draft)]


def _assign_sections(
    entries: Sequence[tuple[int, Mapping[str, Any]]],
    target_sections: Sequence[ProfileSectionName],
) -> list[tuple[int, ProfileSectionName, Mapping[str, Any]]]:
    """
    Resolve each new entry's section. With target sections, entries elsewhere
    are moved onto the targets nothing was drafted for (in order) or dropped.
    """
    named = [(index, str(entry.get("section") or "").strip(), entry) for index, entry in entries]
    if not target_sections:
        return [
            (
                index,
                cast(ProfileSectionName, sec) if sec in EMBEDDED_SECTION_NAMES else "projects",
                entry,
            )
            for index, sec, entry in named
        ]
    kept: list[tuple[int, ProfileSectionName, Mapping[str, Any]]] = [
        (index, cast(ProfileSectionName, sec), entry)
        for index, sec, entry in named
        if sec in target_sections
    ]
    drafted = {sec for _, sec, _ in kept}
    missing: list[ProfileSectionName] = [sec for sec in target_sections if sec not in drafted]
    strays = [(index, entry) for index, sec, entry in named if sec not in target_sections]
    kept.extend(
        (index, sec, entry) for sec, (index, entry) in zip(missing, strays, strict=False)
    )
    return kept


def _matched_skill_ids(raw: Any, valid_skill_ids: set[str]) -> list[str]:
    matched: list[str] = []
    if isinstance(raw, list):
        for sid in raw:
            token = str(sid).strip()
            if token in valid_skill_ids and token not in matched:
                matched.append(token)
    return matched


def _star_gaps_for(section: str, answer: Mapping[str, Any]) -> list[str]:
    if section in STAR_REQUIRED_SECTIONS or section in STAR_OPTIONAL_SECTIONS:
        return _normalize_star_gaps(answer.get("star_gaps"))
    return []


def _change_draft(
    change: ChangeRequest,
    valid_skill_ids: set[str],
    known_links: KnownLinks,
) -> tuple[IntakeEntryDraft, Mapping[str, Any]]:
    """The draft for an update (stored entry plus the changes) or a delete."""
    answer = change.answer
    rationale = str(answer.get("rationale") or "").strip()
    label = entry_label(change.section, change.stored)
    if change.action == "delete":
        draft = IntakeEntryDraft(
            section=change.section,
            item=dict(change.stored),
            matched_skill_ids=[],
            suggested_new_skills=[],
            rationale=rationale or f"Removes the stored {change.section} entry.",
            star_gaps=[],
            action="delete",
            item_id=change.item_id,
            item_label=label,
        )
        return draft, answer
    changed = answer.get("item")
    merged = merge_update(change.stored, changed if isinstance(changed, Mapping) else {})
    matched_ids = _matched_skill_ids(answer.get("matched_skill_ids"), valid_skill_ids)
    linked, left_out = with_known_link(change.section, merged, known_links, change.stored)
    item = _normalize_section_payload(change.section, linked, valid_skill_ids, matched_ids)
    if change.section in {"projects", "experiences"}:
        matched_ids = list(item.get("techStackRefs", []))
    draft = IntakeEntryDraft(
        section=change.section,
        item=item,
        matched_skill_ids=matched_ids,
        suggested_new_skills=[],
        rationale=rationale or f"Updates the stored {change.section} entry.",
        star_gaps=_star_gaps_for(change.section, answer),
        action="update",
        item_id=change.item_id,
        item_label=label,
        left_out_link=left_out,
    )
    return draft, answer


def _create_draft(
    section: ProfileSectionName,
    answer: Mapping[str, Any],
    valid_skill_ids: set[str],
    known_links: KnownLinks,
) -> IntakeEntryDraft:
    matched_ids = _matched_skill_ids(answer.get("matched_skill_ids"), valid_skill_ids)
    rationale = str(answer.get("rationale") or "").strip()
    linked, left_out = with_known_link(
        section, cast(Mapping[str, Any], answer["item"]), known_links
    )
    item = _normalize_section_payload(section, linked, valid_skill_ids, matched_ids)
    if section in {"projects", "experiences"}:
        matched_ids = list(item.get("techStackRefs", []))
    return IntakeEntryDraft(
        section=section,
        item=item,
        matched_skill_ids=matched_ids,
        suggested_new_skills=[],
        rationale=rationale or "Drafted from your career notes.",
        star_gaps=_star_gaps_for(section, answer),
        left_out_link=left_out,
    )


def _core_draft(answer: Mapping[str, Any], profile: Mapping[str, Any]) -> IntakeEntryDraft | None:
    """The tagline/about rewrite the input asked for, merged into the current texts."""
    changes = answer.get("item")
    requested = (
        {key: value for key, value in changes.items() if key in CORE_FIELDS}
        if isinstance(changes, Mapping)
        else {}
    )
    current = current_core_texts(profile)
    merged = merge_update(current, requested)
    if merged == current:
        return None
    rationale = str(answer.get("rationale") or "").strip()
    return IntakeEntryDraft(
        section=CORE_TARGET,
        item={key: _fill_localized_str(merged.get(key)) for key in CORE_FIELDS},
        matched_skill_ids=[],
        suggested_new_skills=[],
        rationale=rationale or "Updates your tagline and about summary.",
        star_gaps=_star_gaps_for(CORE_TARGET, answer),
        action="update",
        item_label="Tagline & About",
    )


def parse_and_normalize_intake_draft(
    raw_output: str,
    *,
    existing_skills: Sequence[Mapping[str, Any]],
    target_sections: Sequence[IntakeTargetName] = (),
    profile: Mapping[str, Any] | None = None,
    source_text: str = "",
) -> list[IntakeEntryDraft]:
    """
    Parse raw LLM JSON output into schema-validated Career Database drafts: new
    entries, updates or deletes of the stored entries in `profile`, and a
    rewrite of its tagline and about (`profileCore`). `source_text` is what the
    candidate wrote and attached, where a new link must come from.
    """
    return _drafts_from(
        extract_json_object(raw_output),
        existing_skills=existing_skills,
        target_sections=target_sections,
        profile=profile or {},
        source_text=source_text,
    )


def _drafts_from(
    parsed: Mapping[str, Any],
    *,
    existing_skills: Sequence[Mapping[str, Any]],
    target_sections: Sequence[IntakeTargetName],
    profile: Mapping[str, Any],
    source_text: str,
) -> list[IntakeEntryDraft]:
    """The parsed output's drafts, in its order: the chosen sections, then what it implies."""
    limit = max(MAX_INTAKE_DRAFTS, len(target_sections) + len(IMPLIED_TARGETS))
    answers = list(enumerate(_raw_entries(parsed, limit)))
    implied = {index for index, answer in answers if _is_implied(answer, target_sections)}
    valid_skill_ids = {
        str(skill.get("_id")).strip()
        for skill in existing_skills
        if skill.get("_id")
    }
    asked = [pair for pair in answers if pair[0] not in implied]
    extra = [pair for pair in answers if pair[0] in implied]
    known_links = KnownLinks(source_text, profile)
    ordered = _resolve_answers(asked, profile, target_sections, valid_skill_ids, known_links)
    ordered.extend(
        (index, replace(draft, implied=True), answer)
        for index, draft, answer in _resolve_answers(
            extra, profile, (), valid_skill_ids, known_links
        )
    )
    ordered.sort(key=lambda row: row[0])

    # Skills suggested next to "entries" go to the first entry that links skills.
    shared = parsed.get("suggested_new_skills") if "entries" in parsed else None
    linking = next(
        (
            pos
            for pos, (_, draft, _) in enumerate(ordered)
            if draft.section in {"projects", "experiences"} and draft.action != "delete"
        ),
        0,
    )
    drafts: list[IntakeEntryDraft] = []
    for pos, (_, draft, answer) in enumerate(ordered):
        links_skills = draft.action != "delete" and draft.section != CORE_TARGET
        suggestions = answer.get("suggested_new_skills") if links_skills else None
        if pos == linking and isinstance(shared, list):
            suggestions = [*(suggestions or []), *shared]
        drafts.append(
            replace(
                draft,
                suggested_new_skills=_normalize_suggested_skills(suggestions, existing_skills),
            )
        )
    return _drop_stored_awards(drafts, profile)


def _resolve_answers(
    answers: Sequence[tuple[int, Mapping[str, Any]]],
    profile: Mapping[str, Any],
    target_sections: Sequence[IntakeTargetName],
    valid_skill_ids: set[str],
    known_links: KnownLinks,
) -> list[tuple[int, IntakeEntryDraft, Mapping[str, Any]]]:
    """Each answer's draft (position, draft, answer), limited to `target_sections` if given."""
    core_answers = [
        pair for pair in answers if str(pair[1].get("section") or "").strip() == CORE_TARGET
    ]
    entry_answers = [pair for pair in answers if pair not in core_answers]
    section_targets: list[ProfileSectionName] = [
        cast(ProfileSectionName, sec) for sec in target_sections if sec != CORE_TARGET
    ]
    if target_sections and not section_targets:
        entry_answers = []
    changes, creates = split_change_requests(entry_answers, profile, section_targets)
    # A target section an update or delete already covers gets no new entry.
    open_targets: list[ProfileSectionName] = [
        sec for sec in section_targets if sec not in {change.section for _, change in changes}
    ]
    assigned = (
        _assign_sections(creates, open_targets) if open_targets or not target_sections else []
    )
    resolved: list[tuple[int, IntakeEntryDraft, Mapping[str, Any]]] = [
        (index, *_change_draft(change, valid_skill_ids, known_links)) for index, change in changes
    ]
    if not target_sections or CORE_TARGET in target_sections:
        for index, answer in core_answers:
            core_draft = _core_draft(answer, profile)
            if core_draft is not None:
                resolved.append((index, core_draft, answer))
    resolved.extend(
        (index, _create_draft(section, answer, valid_skill_ids, known_links), answer)
        for index, section, answer in assigned
    )
    return resolved


@dataclass(frozen=True)
class _Context:
    """What the user gave the assistant to read."""

    text: str
    images: list[bytes]
    attachments_count: int
    # A sentence for each file that is longer than what is used of it.
    cut_files: list[str]


def _collect_multimodal_context(
    *,
    notes: str,
    encoded_images: Sequence[str],
    uploaded_files: Sequence[tuple[str, str]],
    active_provider: str,
) -> _Context:
    """Decode uploaded files/images and combine OCR or notes into prompt context."""
    cleaned_notes = (notes or "").strip()
    if not cleaned_notes and not encoded_images and not uploaded_files:
        raise ValueError(
            "Provide career notes, at least one image, or at least one document file."
        )
    if len(encoded_images) > MAX_IMAGES_PER_REQUEST:
        raise ValueError(
            f"At most {MAX_IMAGES_PER_REQUEST} images can be attached per intake draft."
        )
    if len(uploaded_files) > MAX_INTAKE_FILES:
        raise ValueError(
            f"At most {MAX_INTAKE_FILES} files can be attached per intake draft."
        )

    decoded_images = [decode_and_validate_image(img) for img in encoded_images]
    context_blocks: list[str] = [cleaned_notes] if cleaned_notes else []

    cut_files: list[str] = []
    for filename, content_b64 in uploaded_files:
        file = extract_text_from_uploaded_file(filename, content_b64)
        block = f"[Attached document: {filename}]\n{file.text}"
        if file.is_cut:
            block += "\n[The document goes on]"
            cut_files.append(
                f"“{filename}” is long: only its first {len(file.text):,} of "
                f"{file.total_chars:,} characters were used. Paste what is missing into the notes."
            )
        context_blocks.append(block)

    vision_images: list[bytes] = []
    if decoded_images:
        if active_provider == "ollama":
            ocr_result = extract_text_with_tesseract(decoded_images)
            if ocr_result.job_description.strip():
                context_blocks.append(
                    f"[Image OCR transcript]\n{ocr_result.job_description.strip()}"
                )
        else:
            vision_images = decoded_images

    combined_context = "\n\n".join(context_blocks).strip()
    if not combined_context and vision_images:
        combined_context = "Extract all career details shown in the attached images."
    return _Context(
        combined_context, vision_images, len(decoded_images) + len(uploaded_files), cut_files
    )


def draft_career_intake(  # pylint: disable=too-many-arguments,too-many-locals
    *,
    notes: str,
    professional_data: Mapping[str, Any],
    target_sections: Sequence[IntakeTargetName] = (),
    encoded_images: Sequence[str] = (),
    uploaded_files: Sequence[tuple[str, str]] = (),
    provider: str | None = None,
    gemini_tier: str | None = None,
    agent: BaseAgent | None = None,
) -> IntakeDraftResult:
    """
    Extract multimodal notes, screenshots, and documents into trilingual,
    schema-validated Career Database drafts without writing to MongoDB. With
    `target_sections`, exactly those sections are drafted (one entry each).
    """
    active_provider = Config.resolve_provider(provider)
    given = _collect_multimodal_context(
        notes=notes,
        encoded_images=encoded_images,
        uploaded_files=uploaded_files,
        active_provider=active_provider,
    )

    existing_skills_raw = professional_data.get("skills")
    existing_skills = (
        [item for item in existing_skills_raw if isinstance(item, Mapping)]
        if isinstance(existing_skills_raw, list)
        else []
    )

    existing_entries = format_stored_context(
        professional_data,
        target_sections,
        INTAKE_TARGETS,
        given.text,
        max_chars=PROFILE_CHARS.get(active_provider, PROFILE_CHARS["ollama"]),
    )
    limit = CONTEXT_CHARS.get(active_provider, CONTEXT_CHARS["ollama"])
    prompt = build_intake_prompt(
        context_text=given.text[:limit],
        existing_skills=existing_skills,
        existing_entries=existing_entries,
        target_sections=target_sections,
        has_attached_images=bool(given.images),
    )

    answer = ask_for_json(
        prompt,
        professional_data=professional_data,
        provider=active_provider,
        gemini_tier=gemini_tier,
        images=given.images,
        agent=agent,
    )
    entries = _drafts_from(
        answer.data,
        existing_skills=existing_skills,
        target_sections=target_sections,
        profile=professional_data,
        source_text=given.text,
    )
    messages = [_answer_text(answer.data) or ("" if entries else NOTHING_DRAFTED_MESSAGE)]
    messages += given.cut_files
    if len(given.text) > limit:
        messages.append(
            "Your notes and what you added to them are too long to be read at once: only the "
            f"first {limit:,} characters were used. Draft the rest separately."
        )
    return IntakeDraftResult(
        entries=entries,
        message="\n\n".join(filter(None, messages)),
        provider_used=answer.provider_used,
        model_used=answer.model_used,
        extracted_attachments_count=given.attachments_count,
    )


def _skill_ids_by_name(skills: Sequence[Any]) -> dict[str, str]:
    """Each stored skill's id under every (lower-cased) localized name."""
    by_name: dict[str, str] = {}
    for existing in skills:
        if not isinstance(existing, Mapping):
            continue
        sid = str(existing.get("_id") or "").strip()
        name_map = existing.get("name")
        if sid and isinstance(name_map, Mapping):
            for val in name_map.values():
                token = str(val or "").strip().lower()
                if token:
                    by_name[token] = sid
    return by_name


def _new_and_linked_skills(
    new_skills: Sequence[dict[str, Any]], existing_by_name: dict[str, str]
) -> tuple[list[dict[str, Any]], list[str]]:
    """
    The approved skills to create, each with its `_id`, reusing a stored skill with the
    same English name. Returns (skills to create, ids to link), each once.
    """
    to_create: list[dict[str, Any]] = []
    linked_skill_ids: list[str] = []
    for skill_payload in new_skills:
        validated_skill = validate_section_item_payload("skills", dict(skill_payload))
        en_name = str(validated_skill.get("name", {}).get("en") or "").strip().lower()
        skill_id = existing_by_name.get(en_name) if en_name else None
        if skill_id is None:
            new_oid = ObjectId()
            to_create.append({"_id": new_oid, **validated_skill})
            skill_id = str(new_oid)
            if en_name:
                existing_by_name[en_name] = skill_id
        if skill_id not in linked_skill_ids:
            linked_skill_ids.append(skill_id)
    return to_create, linked_skill_ids


def commit_intake_draft(
    repo: ProfessionalRepository,
    *,
    section: ProfileSectionName,
    item: dict[str, Any],
    new_skills: Sequence[dict[str, Any]] = (),
    professional_id: str | None = None,
    hide_on_website: Sequence[str] = (),
    item_id: str | None = None,
) -> IntakeCommitResult:
    """
    Commit approved new skills (deduplicated) and the drafted career record
    to MongoDB, automatically linking newly created skill IDs into `techStackRefs`.
    With `item_id`, the record replaces that existing entry instead of being
    added. Skills and record are one write: a refused or interrupted commit
    stores neither.
    """
    profile_snapshot, _ = repo.get_profile_snapshot(professional_id)
    target_id = (item_id or "").strip() or None
    to_create, linked_skill_ids = _new_and_linked_skills(
        new_skills, _skill_ids_by_name(profile_snapshot.get("skills") or [])
    )

    payload_to_save = dict(item)
    if section in {"projects", "experiences"}:
        refs = [
            str(ref).strip()
            for ref in payload_to_save.get("techStackRefs", [])
            if str(ref).strip()
        ]
        for sid in linked_skill_ids:
            if sid not in refs:
                refs.append(sid)
        payload_to_save["techStackRefs"] = refs

    saved_item, updated_profile, updated_counts = repo.save_item_with_skills(
        section,
        payload_to_save,
        item_id=target_id,
        new_skills=to_create,
        professional_id=professional_id,
        hide_on_website=hide_on_website,
    )
    return IntakeCommitResult(
        section=section,
        item_id=str(saved_item["_id"]),
        item=saved_item,
        created_skill_ids=[str(skill["_id"]) for skill in to_create],
        profile=updated_profile,
        counts=updated_counts,
        updated=bool(target_id),
    )
