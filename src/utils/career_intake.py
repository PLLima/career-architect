"""
Multimodal Career Intake assistant.

Transforms freeform notes, pasted screenshots/certificates, and uploaded PDF,
Markdown/text, or source-code files into schema-validated, trilingual (`en`, `fr`, `pt-br`)
Career Database drafts ready for human review and MongoDB commit. One request can
yield several entries, e.g. an award-winning project drafts both a `projects` and
an `achievements` entry.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, cast

from pydantic import ValidationError

from src.agents.base import AgentFactory, BaseAgent, strip_thinking_blocks
from src.api.profile_schemas import (
    EMBEDDED_SECTION_NAMES,
    ProfileSectionCounts,
    ProfileSectionName,
    validate_section_item_payload,
)
from src.config import Config
from src.db.professional_crud import ProfessionalRepository, ProfileItemNotFoundError
from src.utils.jd_image_extractor import (
    MAX_IMAGES_PER_REQUEST,
    decode_and_validate_image,
    extract_text_with_tesseract,
)
from src.utils.networking_context import extract_text_from_uploaded_file
from src.utils.pii_shield import PIIShield

MAX_INTAKE_FILES = 5
MAX_COMBINED_CONTEXT_CHARS = 18_000
MAX_STAR_GAPS = 4
# Most entries one intake request may draft.
MAX_INTAKE_DRAFTS = 4
# STAR (Situation/Task, Action, Result) is required for the record sections with
# bullets, optional for achievements, and not used for the others.
STAR_REQUIRED_SECTIONS: frozenset[str] = frozenset(
    {"projects", "experiences", "education", "volunteering"}
)
STAR_OPTIONAL_SECTIONS: frozenset[str] = frozenset({"achievements"})
# Sections the intake drafts entries for (skills come in as suggestions).
INTAKE_SECTIONS: tuple[ProfileSectionName, ...] = (
    "projects",
    "experiences",
    "education",
    "achievements",
    "volunteering",
    "languages",
    "interests",
    "focusAreas",
)
LOCALES: tuple[str, str, str] = ("en", "fr", "pt-br")

_JSON_FENCE_RE = re.compile(
    r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL | re.IGNORECASE
)
_YEAR_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_YEAR_ONLY_RE = re.compile(r"^(\d{4})$")
# Markdown inline code (`pdflatex`) is not part of the Career Database
# notation (*bold*, **italic**), so the backticks are dropped from drafts.
_INLINE_CODE_RE = re.compile(r"`+([^`]*)`+")

_SECTION_SCHEMAS_HINT: dict[str, str] = {
    "projects": (
        '{"url": "", "timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null"}, '
        '"metadata": {"showOnWebsite": true, "priorityScore": 50}, '
        '"name": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"techStackRefs": ["<existing_skill_id>"]}'
    ),
    "experiences": (
        '{"companyUrl": "", "timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null"}, '
        '"metadata": {"showOnWebsite": true}, '
        '"title": {"en": "", "fr": "", "pt-br": ""}, '
        '"company": {"en": "", "fr": "", "pt-br": ""}, '
        '"location": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"techStackRefs": ["<existing_skill_id>"]}'
    ),
    "education": (
        '{"institutionUrl": "", '
        '"timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null", '
        '"courseworkEndDate": null}, '
        '"metadata": {"ongoing": false, "showOnWebsite": true, "type": "degree"}, '
        '"degree": {"en": "", "fr": "", "pt-br": ""}, '
        '"institution": {"en": "", "fr": "", "pt-br": ""}, '
        '"country": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"highlights": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}, '
        '"resumeDescription": {"en": "", "fr": "", "pt-br": ""}}'
    ),
    "achievements": (
        '{"link": "", "dateIssued": ["YYYY-MM"], '
        '"metadata": {"displayTitle": {"en": "", "fr": "", "pt-br": ""}, '
        '"linkText": {"en": "", "fr": "", "pt-br": ""}, "showOnWebsite": true}, '
        '"event": {"en": "", "fr": "", "pt-br": ""}, '
        '"eventType": {"en": "", "fr": "", "pt-br": ""}, '
        '"awardOrRole": {"en": "", "fr": "", "pt-br": ""}, '
        '"issuer": {"en": "", "fr": "", "pt-br": ""}}'
    ),
    "volunteering": (
        '{"organizationUrl": "", '
        '"timeline": {"startDate": "YYYY-MM", "endDate": "YYYY-MM or null"}, '
        '"metadata": {"showOnWebsite": true}, '
        '"roleTitle": {"en": "", "fr": "", "pt-br": ""}, '
        '"organization": {"en": "", "fr": "", "pt-br": ""}, '
        '"location": {"en": "", "fr": "", "pt-br": ""}, '
        '"briefDescription": {"en": "", "fr": "", "pt-br": ""}, '
        '"detailedDescription": {"en": [""], "fr": [""], "pt-br": [""]}}'
    ),
    "languages": (
        '{"language": {"en": "", "fr": "", "pt-br": ""}, '
        '"level": {"en": "", "fr": "", "pt-br": ""}, '
        '"frameworkOrStandard": "CEFR", '
        '"metadata": {"displayOrder": 10}}'
    ),
    "interests": (
        '{"title": {"en": "", "fr": "", "pt-br": ""}, '
        '"description": {"en": "", "fr": "", "pt-br": ""}, '
        '"metadata": {"showOnWebsite": true, "displayOrder": 10}}'
    ),
    "focusAreas": (
        '{"icon": "Code", "title": {"en": "", "fr": "", "pt-br": ""}, '
        '"description": {"en": "", "fr": "", "pt-br": ""}, '
        '"metadata": {"displayOrder": 10, "isActive": true}}'
    ),
    "skills": (
        '{"category": "hard_skill", "subCategory": "Tools & Environments", '
        '"name": {"en": "", "fr": "", "pt-br": ""}, "proficiencyLevel": 4, '
        '"metadata": {"displayOrder": 50}}'
    ),
}


@dataclass(frozen=True)
class IntakeEntryDraft:
    """One schema-validated entry drafted by the Career Intake assistant."""

    section: ProfileSectionName
    item: dict[str, Any]
    matched_skill_ids: list[str]
    suggested_new_skills: list[dict[str, Any]]
    rationale: str
    # Follow-up questions for missing STAR details (mainly measurable results).
    star_gaps: list[str]


@dataclass(frozen=True)
class IntakeDraftResult:
    """Validated trilingual drafts produced by the Multimodal Career Intake assistant."""

    entries: list[IntakeEntryDraft]
    provider_used: str
    model_used: str
    extracted_attachments_count: int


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


def _current_year_month() -> str:
    return datetime.now(UTC).strftime("%Y-%m")


def _coerce_year_month(raw: Any, *, allow_none: bool) -> str | None:
    if raw is None:
        return None if allow_none else _current_year_month()
    text = str(raw).strip()
    if not text or text.lower() in {"present", "ongoing", "current", "now", "null"}:
        return None if allow_none else _current_year_month()
    if _YEAR_MONTH_RE.match(text):
        return text
    if len(text) >= 7 and _YEAR_MONTH_RE.match(text[:7]):
        return text[:7]
    year_match = _YEAR_ONLY_RE.match(text)
    if year_match:
        return f"{year_match.group(1)}-01"
    return None if allow_none else _current_year_month()


def _clean_draft_text(value: Any) -> str:
    """Trim drafted text and unwrap Markdown inline code the notation lacks."""
    return _INLINE_CODE_RE.sub(r"\1", str(value)).strip()


def _fill_localized_str(raw: Any, fallback: str = "") -> dict[str, str]:
    result: dict[str, str] = {}
    if isinstance(raw, Mapping):
        for k, v in raw.items():
            key = str(k).strip().lower()
            if key and v is not None:
                result[key] = _clean_draft_text(v)
    elif isinstance(raw, str) and raw.strip():
        result["en"] = _clean_draft_text(raw)

    seed = next((v for v in result.values() if v), fallback)
    for locale in LOCALES:
        if not result.get(locale):
            result[locale] = seed
    return result


def _fill_localized_list(raw: Any) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    if isinstance(raw, Mapping):
        for k, v in raw.items():
            key = str(k).strip().lower()
            if not key:
                continue
            if isinstance(v, list):
                result[key] = [
                    _clean_draft_text(item) for item in v if str(item).strip()
                ]
            elif isinstance(v, str) and v.strip():
                result[key] = [_clean_draft_text(v)]
    elif isinstance(raw, list):
        cleaned = [_clean_draft_text(item) for item in raw if str(item).strip()]
        if cleaned:
            result["en"] = cleaned

    seed = next((vals for vals in result.values() if vals), [])
    for locale in LOCALES:
        if not result.get(locale):
            result[locale] = list(seed)
    return result


def _normalize_timeline(raw: Any, *, include_coursework: bool = False) -> dict[str, Any]:
    src = raw if isinstance(raw, Mapping) else {}
    timeline: dict[str, Any] = {
        "startDate": _coerce_year_month(src.get("startDate"), allow_none=False),
        "endDate": _coerce_year_month(src.get("endDate"), allow_none=True),
    }
    if include_coursework:
        cw = _coerce_year_month(src.get("courseworkEndDate"), allow_none=True)
        if cw is not None:
            timeline["courseworkEndDate"] = cw
    return timeline


def _normalize_section_payload(
    section: ProfileSectionName,
    raw_item: Mapping[str, Any],
    valid_skill_ids: set[str],
    matched_skill_ids: Sequence[str],
) -> dict[str, Any]:
    """Repair common LLM omissions before running strict Pydantic schema validation."""
    item = dict(raw_item)

    if section in {"projects", "experiences", "volunteering"}:
        item["timeline"] = _normalize_timeline(item.get("timeline"))
    elif section == "education":
        item["timeline"] = _normalize_timeline(
            item.get("timeline"), include_coursework=True
        )
    elif section == "achievements":
        raw_dates = item.get("dateIssued")
        dates_list = raw_dates if isinstance(raw_dates, list) else [raw_dates]
        coerced = [
            dt
            for dt in (_coerce_year_month(d, allow_none=True) for d in dates_list)
            if dt is not None
        ]
        item["dateIssued"] = coerced or [_current_year_month()]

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

    title_fields = {"name", "title", "degree", "event", "roleTitle", "language"}
    for field in localized_str_fields.get(section, ()):
        fallback = "Untitled" if field in title_fields else ""
        item[field] = _fill_localized_str(item.get(field), fallback=fallback)

    for field in localized_list_fields.get(section, ()):
        item[field] = _fill_localized_list(item.get(field))

    if section == "skills":
        item["category"] = str(item.get("category") or "hard_skill").strip() or "hard_skill"
        raw_sub = str(item.get("subCategory") or "Tools & Environments").strip()
        item["subCategory"] = raw_sub or "Tools & Environments"

    if section in {"projects", "experiences"}:
        combined_refs: list[str] = []
        raw_refs = item.get("techStackRefs")
        candidates: list[str] = []
        if isinstance(raw_refs, list):
            candidates.extend(str(ref).strip() for ref in raw_refs)
        candidates.extend(str(ref).strip() for ref in matched_skill_ids)
        for ref in candidates:
            if ref in valid_skill_ids and ref not in combined_refs:
                combined_refs.append(ref)
        item["techStackRefs"] = combined_refs

    if not isinstance(item.get("metadata"), Mapping):
        item.pop("metadata", None)
    elif section == "achievements":
        meta = dict(item["metadata"])
        meta["displayTitle"] = _fill_localized_str(
            meta.get("displayTitle"),
            fallback=item["event"].get("en", ""),
        )
        meta["linkText"] = _fill_localized_str(meta.get("linkText"))
        item["metadata"] = meta

    return validate_section_item_payload(section, item)


def _format_existing_skills_catalog(skills: Sequence[Mapping[str, Any]]) -> str:
    if not skills:
        return "(none registered yet)"
    lines: list[str] = []
    for skill in skills[:80]:
        sid = str(skill.get("_id") or "").strip()
        name_map = skill.get("name")
        en_name = (
            str(name_map.get("en") or next(iter(name_map.values()), ""))
            if isinstance(name_map, Mapping)
            else str(name_map or "")
        ).strip()
        if not sid or not en_name:
            continue
        cat = str(skill.get("category") or "hard_skill").strip()
        sub = str(skill.get("subCategory") or "").strip()
        lines.append(f"- {sid} | {en_name} ({cat} / {sub})")
    return "\n".join(lines) if lines else "(none registered yet)"


def _schema_block(target_sections: Sequence[ProfileSectionName]) -> str:
    """Which sections to draft, with their exact item schemas."""
    sections = target_sections or INTAKE_SECTIONS
    names = ", ".join(sections)
    schemas = "\n".join(f'- "{sec}": {_SECTION_SCHEMAS_HINT[sec]}' for sec in sections)
    if target_sections:
        return (
            f"Target sections (FIXED): draft exactly one entry for EACH of: {names}.\n"
            f"Item schemas:\n{schemas}"
        )
    return (
        f"Choose the best section for each record from: {names}.\n"
        "Draft ONE entry unless the input clearly describes several records, or one "
        "record that belongs in more than one section (e.g. an award-winning project is a "
        "`projects` entry AND an `achievements` entry). "
        f"At most {MAX_INTAKE_DRAFTS} entries.\n"
        f"Exact item schemas:\n{schemas}"
    )


def _star_rules(sections: Sequence[ProfileSectionName]) -> str:
    """Rules 6-7: STAR where it applies to the sections in play, plain text elsewhere."""
    required = [sec for sec in sections if sec in STAR_REQUIRED_SECTIONS]
    optional = [sec for sec in sections if sec in STAR_OPTIONAL_SECTIONS]
    plain = [
        sec
        for sec in sections
        if sec not in STAR_REQUIRED_SECTIONS and sec not in STAR_OPTIONAL_SECTIONS
    ]
    rules = ["6. STAR method (Situation/Task, Action, Result), only where it applies:\n"]
    if required:
        rules.append(
            f"   - REQUIRED for {', '.join(required)}: every `detailedDescription` and "
            "`highlights` bullet (2-5 bullets, one achievement each, at most ~30 words, no "
            "first-person pronoun) follows STAR:\n"
            "     - Situation/Task: a short clause with the context, problem, or goal.\n"
            "     - Action: open with a strong past-tense verb and name the concrete methods "
            "and *technologies* the candidate used.\n"
            "     - Result: end with the measurable outcome from the input (%, time or cost "
            "saved, throughput, scale, users, ranking, grade) in *bold*.\n"
            "     `briefDescription` is ONE sentence: what was built or done, the key "
            "technologies, and the headline result.\n"
        )
    if optional:
        rules.append(
            f"   - OPTIONAL for {', '.join(optional)}: when the input gives a result or "
            "ranking (e.g. *2nd of 40 teams*), state it; otherwise keep the facts plain.\n"
        )
    if plain:
        rules.append(
            f"   - NOT used for {', '.join(plain)}: write short, plain descriptions without "
            "metrics or results framing, and never ask follow-up questions for them.\n"
        )
    rules.append(
        "7. Results MUST come from the input; NEVER estimate or round up numbers. When a "
        "STAR bullet or result has no measurable outcome, state the strongest factual "
        "outcome instead and add a short English question to that entry's `star_gaps` "
        "asking for the missing detail (e.g. 'How much faster was the new pipeline than the "
        f"old one?'). Ask at most {MAX_STAR_GAPS} questions per entry; use [] when it is "
        "complete or STAR does not apply.\n"
    )
    return "".join(rules)


def build_intake_prompt(
    *,
    context_text: str,
    existing_skills: Sequence[Mapping[str, Any]],
    target_sections: Sequence[ProfileSectionName] = (),
    has_attached_images: bool = False,
) -> str:
    """Build the strict JSON-output Career Intake prompt with trilingual rules."""
    schema_block = _schema_block(target_sections)

    image_note = (
        "Also read all attached image(s) carefully (certificates, award badges, "
        "project screenshots, or transcripts) and extract every verifiable metric, "
        "date, institution, and technology shown.\n"
        if has_attached_images
        else ""
    )

    skills_catalog = _format_existing_skills_catalog(existing_skills)

    return (
        "You are Career Architect's Multimodal Career Intake assistant.\n"
        "Convert the candidate's raw notes and attachments into strictly "
        "factual, trilingual (en, fr, pt-br) MongoDB Career Database records.\n\n"
        "RULES:\n"
        "1. NEVER invent metrics, employers, dates, or degrees not present in the input.\n"
        "2. Populate ALL three locales ('en', 'fr', 'pt-br') with native phrasing:\n"
        "   - EN: crisp active resume English.\n"
        "   - FR: natural French with action nouns/infinitives and "
        "non-breaking space before ':' / ';'.\n"
        "   - PT-BR: natural Brazilian Portuguese with 1st-person past active "
        "verbs and localized decimals.\n"
        "3. Use raw database emphasis notation ONLY: *term* for bold key technologies/metrics, "
        "**term** for italic emphasis. Never nest bold and italic. Plain text otherwise: "
        "no Markdown headings, lists, links, or backticks.\n"
        "4. Dates MUST use YYYY-MM (or null for ongoing endDate).\n"
        "5. For experiences/projects, reuse existing skill _ids from the catalog below inside "
        "`matched_skill_ids` and `item.techStackRefs`. Put genuinely new skills NOT in the "
        "catalog inside `suggested_new_skills`.\n"
        f"{_star_rules(target_sections or INTAKE_SECTIONS)}"
        f"{image_note}\n"
        f"{schema_block}\n\n"
        f"EXISTING SKILLS CATALOG:\n{skills_catalog}\n\n"
        "Return ONLY valid JSON with this exact top-level shape:\n"
        "{\n"
        '  "entries": [\n'
        "    {\n"
        '      "section": "<section_name>",\n'
        '      "item": { ... },\n'
        '      "matched_skill_ids": ["<existing_skill_id>"],\n'
        '      "suggested_new_skills": [\n'
        '        {"category": "hard_skill", "subCategory": "Tools & Environments", '
        '"name": {"en": "", "fr": "", "pt-br": ""}, "proficiencyLevel": 4}\n'
        "      ],\n"
        '      "rationale": "1-2 sentences explaining the section and extracted facts.",\n'
        '      "star_gaps": ["Question about a missing STAR detail, usually a result"]\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        f"CANDIDATE INPUT:\n{context_text[:MAX_COMBINED_CONTEXT_CHARS]}"
    )


def _extract_json_object(raw_output: str) -> dict[str, Any]:
    cleaned = strip_thinking_blocks(raw_output).strip()
    if not cleaned:
        raise ValueError("LLM returned an empty response while drafting career entry.")

    candidate = cleaned
    fence = _JSON_FENCE_RE.search(cleaned)
    if fence:
        candidate = fence.group(1)
    elif not cleaned.startswith("{"):
        start_idx = cleaned.find("{")
        end_idx = cleaned.rfind("}")
        if start_idx != -1 and end_idx > start_idx:
            stop_idx = end_idx + 1
            candidate = cleaned[start_idx:stop_idx]

    try:
        parsed = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise ValueError(
            f"Unable to parse structured JSON from intake assistant output: {exc}"
        ) from exc

    if not isinstance(parsed, dict):
        raise ValueError(  # noqa: TRY004
            "Intake assistant output must be a JSON object."
        )
    return parsed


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
        raw_prof = entry.get("proficiencyLevel")
        prof_val: int | None = None
        if isinstance(raw_prof, int) and 1 <= raw_prof <= 5:
            prof_val = raw_prof
        raw_sub = str(entry.get("subCategory") or "Tools & Environments").strip()
        candidate_payload: dict[str, Any] = {
            "category": str(entry.get("category") or "hard_skill").strip() or "hard_skill",
            "subCategory": raw_sub or "Tools & Environments",
            "name": name_dict,
            "metadata": {"displayOrder": 50},
        }
        if prof_val is not None:
            candidate_payload["proficiencyLevel"] = prof_val
        try:
            validated = validate_section_item_payload("skills", candidate_payload)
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


def _raw_entries(parsed: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    """The output's entries; a single top-level `item` (older shape) is one entry."""
    raw = parsed.get("entries")
    if isinstance(raw, list):
        entries = [entry for entry in raw if isinstance(entry, Mapping)]
    elif isinstance(parsed.get("item"), Mapping):
        entries = [parsed]
    else:
        entries = []
    entries = [entry for entry in entries if isinstance(entry.get("item"), Mapping)]
    if not entries:
        raise ValueError("Intake assistant JSON is missing the 'item' object.")
    return entries[:MAX_INTAKE_DRAFTS]


def _assign_sections(
    entries: Sequence[Mapping[str, Any]],
    target_sections: Sequence[ProfileSectionName],
) -> list[tuple[ProfileSectionName, Mapping[str, Any]]]:
    """
    Resolve each entry's section. With target sections, entries elsewhere are
    moved onto the targets nothing was drafted for (in order) or dropped.
    """
    named = [(str(entry.get("section") or "").strip(), entry) for entry in entries]
    if not target_sections:
        return [
            (cast(ProfileSectionName, sec) if sec in EMBEDDED_SECTION_NAMES else "projects", entry)
            for sec, entry in named
        ]
    kept: list[tuple[ProfileSectionName, Mapping[str, Any]]] = [
        (cast(ProfileSectionName, sec), entry) for sec, entry in named if sec in target_sections
    ]
    drafted = {sec for sec, _ in kept}
    missing: list[ProfileSectionName] = [sec for sec in target_sections if sec not in drafted]
    strays = [entry for sec, entry in named if sec not in target_sections]
    kept.extend(zip(missing, strays, strict=False))
    return kept


def _matched_skill_ids(raw: Any, valid_skill_ids: set[str]) -> list[str]:
    matched: list[str] = []
    if isinstance(raw, list):
        for sid in raw:
            token = str(sid).strip()
            if token in valid_skill_ids and token not in matched:
                matched.append(token)
    return matched


def parse_and_normalize_intake_draft(
    raw_output: str,
    *,
    existing_skills: Sequence[Mapping[str, Any]],
    target_sections: Sequence[ProfileSectionName] = (),
) -> list[IntakeEntryDraft]:
    """Parse raw LLM JSON output into schema-validated Career Database drafts."""
    parsed = _extract_json_object(raw_output)
    entries = _assign_sections(_raw_entries(parsed), target_sections)
    valid_skill_ids = {
        str(skill.get("_id")).strip()
        for skill in existing_skills
        if skill.get("_id")
    }
    # Skills suggested next to "entries" go to the first entry that links skills.
    shared_suggestions = parsed.get("suggested_new_skills") if "entries" in parsed else None
    linking_index = next(
        (
            index
            for index, (section, _) in enumerate(entries)
            if section in {"projects", "experiences"}
        ),
        0,
    )

    drafts: list[IntakeEntryDraft] = []
    for index, (section, entry) in enumerate(entries):
        matched_ids = _matched_skill_ids(entry.get("matched_skill_ids"), valid_skill_ids)
        rationale = str(entry.get("rationale") or "").strip()
        item = _normalize_section_payload(
            section, cast(Mapping[str, Any], entry["item"]), valid_skill_ids, matched_ids
        )
        if section in {"projects", "experiences"}:
            matched_ids = list(item.get("techStackRefs", []))
        suggestions = entry.get("suggested_new_skills")
        if index == linking_index and isinstance(shared_suggestions, list):
            suggestions = [*(suggestions or []), *shared_suggestions]
        drafts.append(
            IntakeEntryDraft(
                section=section,
                item=item,
                matched_skill_ids=matched_ids,
                suggested_new_skills=_normalize_suggested_skills(suggestions, existing_skills),
                rationale=rationale or f"Drafted {section} entry from supplied career notes.",
                star_gaps=(
                    _normalize_star_gaps(entry.get("star_gaps"))
                    if section in STAR_REQUIRED_SECTIONS or section in STAR_OPTIONAL_SECTIONS
                    else []
                ),
            )
        )
    return drafts


def _collect_multimodal_context(
    *,
    notes: str,
    encoded_images: Sequence[str],
    uploaded_files: Sequence[tuple[str, str]],
    active_provider: str,
) -> tuple[str, list[bytes], int]:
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

    attachments_count = len(decoded_images)
    for filename, content_b64 in uploaded_files:
        extracted_text = extract_text_from_uploaded_file(filename, content_b64)
        context_blocks.append(f"[Attached document: {filename}]\n{extracted_text}")
        attachments_count += 1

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
        combined_context = "Extract all career details shown in the attached image(s)."
    return combined_context, vision_images, attachments_count


def draft_career_intake(  # pylint: disable=too-many-arguments,too-many-locals
    *,
    notes: str,
    professional_data: Mapping[str, Any],
    target_sections: Sequence[ProfileSectionName] = (),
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
    resolved_tier = (
        Config.resolve_gemini_tier(gemini_tier)
        if active_provider == "gemini"
        else None
    )
    combined_context, vision_images, attachments_count = _collect_multimodal_context(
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

    shield = (
        PIIShield.from_professional_data(professional_data)
        if active_provider == "gemini"
        else None
    )
    prompt_context = (
        shield.mask_text(combined_context) if shield is not None else combined_context
    )
    prompt = build_intake_prompt(
        context_text=prompt_context,
        existing_skills=existing_skills,
        target_sections=target_sections,
        has_attached_images=bool(vision_images),
    )

    model_name = Config.get_stage_model(
        active_provider, "reasoner", gemini_tier=resolved_tier
    )
    if agent is not None:
        active_agent = agent
    elif active_provider == "gemini" and resolved_tier == "free":
        active_agent = AgentFactory.create_agent("gemini", gemini_tier="free")
    else:
        active_agent = AgentFactory.create_agent(active_provider)

    raw_output = active_agent.generate(
        prompt=prompt,
        model_name=model_name,
        think=False,
        keep_alive=0 if active_provider == "ollama" else None,
        images=vision_images or None,
    )
    if shield is not None:
        raw_output = shield.restore_text(raw_output)

    entries = parse_and_normalize_intake_draft(
        raw_output,
        existing_skills=existing_skills,
        target_sections=target_sections,
    )
    return IntakeDraftResult(
        entries=entries,
        provider_used=active_provider,
        model_used=model_name,
        extracted_attachments_count=attachments_count,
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


def _create_or_link_skills(
    repo: ProfessionalRepository,
    new_skills: Sequence[dict[str, Any]],
    existing_by_name: dict[str, str],
    *,
    professional_id: str | None,
) -> tuple[list[str], list[str]]:
    """
    Create the approved new skills, reusing a stored skill with the same English
    name. Returns (created ids, ids to link), each id once.
    """
    created_skill_ids: list[str] = []
    linked_skill_ids: list[str] = []
    for skill_payload in new_skills:
        validated_skill = validate_section_item_payload("skills", dict(skill_payload))
        en_name = str(validated_skill.get("name", {}).get("en") or "").strip().lower()
        if en_name and en_name in existing_by_name:
            existing_id = existing_by_name[en_name]
            if existing_id not in linked_skill_ids:
                linked_skill_ids.append(existing_id)
            continue
        skill_id, _, _, _ = repo.create_section_item(
            "skills", validated_skill, professional_id=professional_id
        )
        created_skill_ids.append(skill_id)
        linked_skill_ids.append(skill_id)
        if en_name:
            existing_by_name[en_name] = skill_id
    return created_skill_ids, linked_skill_ids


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
    added. The target entry and the website's project cap are checked first,
    so a refused commit creates no skills.
    """
    profile_snapshot, _ = repo.get_profile_snapshot(professional_id)
    target_id = (item_id or "").strip() or None
    if target_id and not any(
        isinstance(entry, Mapping) and str(entry.get("_id") or "") == target_id
        for entry in profile_snapshot.get(section) or []
    ):
        raise ProfileItemNotFoundError(f"Item '{target_id}' not found in '{section}'.")
    repo.check_website_slots(
        section,
        dict(item),
        item_id=target_id,
        hide_on_website=hide_on_website,
        professional_id=professional_id,
    )
    created_skill_ids, linked_skill_ids = _create_or_link_skills(
        repo,
        new_skills,
        _skill_ids_by_name(profile_snapshot.get("skills") or []),
        professional_id=professional_id,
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

    if target_id:
        saved_item, updated_profile, updated_counts = repo.update_section_item(
            section,
            target_id,
            payload_to_save,
            professional_id=professional_id,
            hide_on_website=hide_on_website,
        )
        saved_id = target_id
    else:
        saved_id, saved_item, updated_profile, updated_counts = repo.create_section_item(
            section,
            payload_to_save,
            professional_id=professional_id,
            hide_on_website=hide_on_website,
        )
    return IntakeCommitResult(
        section=section,
        item_id=saved_id,
        item=saved_item,
        created_skill_ids=created_skill_ids,
        profile=updated_profile,
        counts=updated_counts,
        updated=bool(target_id),
    )
