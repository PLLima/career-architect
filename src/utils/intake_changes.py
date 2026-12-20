"""
Career Intake requests to change or remove stored Career Database entries
("update my Acme internship's end date", "delete my chess interest"): what the
assistant is shown about the stored entries, and how its `update` / `delete`
answers are resolved against them.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal, cast

from src.api.profile_schemas import EMBEDDED_SECTION_NAMES, ProfileSectionName
from src.db.entry_similarity import entry_label, fold_text, identity_texts
from src.utils.intake_prompt import CORE_FIELDS, CORE_TARGET, IMPLIED_TARGETS

# Most stored entries listed per section, and how much of the entries the
# input mentions is shown in full.
MAX_LISTED_ENTRIES = 40
MAX_REFERENCED_ENTRIES = 3
MAX_REFERENCED_CHARS = 6_000
# How much of the career profile and of the chosen sections is shown: enough for
# the cloud model to review everything, and what fits the local context window.
PROFILE_CHARS = {"gemini": 16_000, "ollama": 4_000}
_MAX_FACT_CHARS = 320
# The digest's sections, most telling first, and the text that sums up an entry.
_PROFILE_SUMMARY_FIELDS: dict[str, tuple[str, ...]] = {
    "experiences": ("briefDescription",),
    "education": ("briefDescription", "highlights"),
    "achievements": ("issuer",),
    "projects": ("briefDescription",),
    "volunteering": ("briefDescription",),
    "focusAreas": ("description",),
    "languages": ("level",),
    "interests": ("description",),
}
# Shorter identity values ("Go", "C") are too common to count as a mention.
_MIN_MENTION_CHARS = 3

ChangeAction = Literal["update", "delete"]


@dataclass(frozen=True)
class ChangeRequest:
    """An assistant answer asking to update or delete one stored entry."""

    action: ChangeAction
    section: ProfileSectionName
    item_id: str
    stored: Mapping[str, Any]
    # The assistant's raw answer (changed fields, rationale, skills).
    answer: Mapping[str, Any]


def stored_entries(profile: Mapping[str, Any], section: str) -> list[Mapping[str, Any]]:
    """The section's stored entries that have an id."""
    raw = profile.get(section)
    if not isinstance(raw, list):
        return []
    return [entry for entry in raw if isinstance(entry, Mapping) and entry.get("_id")]


def _mentioned(section: str, entry: Mapping[str, Any], folded_context: str) -> bool:
    padded = f" {folded_context} "
    return any(
        len(text) >= _MIN_MENTION_CHARS and f" {text} " in padded
        for text in identity_texts(section, entry)
    )


def current_core_texts(profile: Mapping[str, Any]) -> dict[str, dict[str, str]]:
    """The profile's stored tagline and about, per language."""
    stored = profile.get("i18n_strings")
    texts: dict[str, dict[str, str]] = {}
    for field in CORE_FIELDS:
        value = stored.get(field) if isinstance(stored, Mapping) else None
        texts[field] = (
            {str(k): str(v) for k, v in value.items() if isinstance(v, str)}
            if isinstance(value, Mapping)
            else {}
        )
    return texts


def in_language(value: Any, locale: str = "en") -> Any:
    """A stored value with its localized texts in `locale`, else English, else any language."""
    if isinstance(value, Mapping):
        if value and set(value) <= {"en", "fr", "pt-br"}:
            texts = (value.get(locale), value.get("en"), *value.values())
            return next((text for text in texts if text), "")
        return {
            key: in_language(child, locale) for key, child in value.items() if key != "metadata"
        }
    return value


def _fact(value: Any) -> str:
    text = in_language(value)
    joined = "; ".join(str(part) for part in text) if isinstance(text, list) else str(text or "")
    return " ".join(joined.split())[:_MAX_FACT_CHARS]


def _period(entry: Mapping[str, Any]) -> str:
    timeline = entry.get("timeline")
    if isinstance(timeline, Mapping):
        return f"{timeline.get('startDate') or '?'} to {timeline.get('endDate') or 'present'}"
    issued = entry.get("dateIssued")
    return ", ".join(str(date) for date in issued) if isinstance(issued, list) else ""


def _by_recency(entry: Mapping[str, Any]) -> str:
    timeline = entry.get("timeline")
    if isinstance(timeline, Mapping):
        return str(timeline.get("endDate") or "9999") + str(timeline.get("startDate") or "")
    return _period(entry)


def format_career_profile(profile: Mapping[str, Any], max_chars: int) -> str:
    """
    One line per stored entry (label, dates, English summary), newest first in
    each section, within `max_chars`: what a review, and the tagline and
    about, are measured against.
    """
    lines = ["CAREER PROFILE (every stored record, summarized):"]
    budget = max_chars
    for section, fields in _PROFILE_SUMMARY_FIELDS.items():
        entries = sorted(stored_entries(profile, section), key=_by_recency, reverse=True)
        for entry in entries:
            facts = [_period(entry), *(_fact(entry.get(field)) for field in fields)]
            summary = " | ".join(fact for fact in facts if fact)
            line = f"- {section}: {entry_label(section, entry)} | {summary}"
            if len(line) > budget:
                continue
            lines.append(line)
            budget -= len(line)
    return "\n".join(lines) if len(lines) > 1 else ""


def _format_chosen_sections(
    profile: Mapping[str, Any], sections: Sequence[str], max_chars: int
) -> list[str]:
    """The English content of the sections the user chose, as far as it fits."""
    lines: list[str] = []
    budget = max_chars
    for section in sections:
        for entry in stored_entries(profile, section):
            content = {"section": section, "_id": str(entry["_id"])}
            content.update({k: v for k, v in in_language(entry).items() if k != "_id"})
            dumped = json.dumps(content, ensure_ascii=False, separators=(",", ":"))
            if len(dumped) <= budget:
                lines.append(dumped)
                budget -= len(dumped)
    return ["CONTENT OF THE CHOSEN SECTIONS (English only):", *lines] if lines else []


def format_stored_context(
    profile: Mapping[str, Any],
    target_sections: Sequence[str],
    all_sections: Sequence[str],
    context_text: str,
    *,
    max_chars: int,
) -> str:
    """Everything the assistant is told about the stored profile."""
    sections = list(target_sections or all_sections)
    sections.extend(sec for sec in IMPLIED_TARGETS if sec not in sections)
    blocks = [format_existing_entries(profile, sections, context_text)]
    blocks.extend(_format_chosen_sections(profile, target_sections, max_chars // 2))
    blocks.append(format_career_profile(profile, max_chars))
    return "\n".join(block for block in blocks if block)


def format_existing_entries(
    profile: Mapping[str, Any],
    sections: Sequence[str],
    context_text: str,
) -> str:
    """
    The stored entries the assistant may update or delete (id and label per
    section), the full content of the few the input mentions by name, and the
    current tagline and about when `profileCore` is in play.
    """
    lines = ["EXISTING ENTRIES (id | label; use these ids to update or delete):"]
    folded_context = fold_text(context_text)
    referenced: list[str] = []
    budget = MAX_REFERENCED_CHARS
    for section in sections:
        if section == CORE_TARGET:
            lines.append(f"{CORE_TARGET} (current tagline and about):")
            lines.append(json.dumps(current_core_texts(profile), ensure_ascii=False))
            continue
        entries = stored_entries(profile, section)[:MAX_LISTED_ENTRIES]
        lines.append(f"{section}:")
        lines.extend(f"- {entry['_id']} | {entry_label(section, entry)}" for entry in entries)
        if not entries:
            lines.append("- (none)")
        for entry in entries:
            if len(referenced) >= MAX_REFERENCED_ENTRIES or not _mentioned(
                section, entry, folded_context
            ):
                continue
            dumped = json.dumps(
                {"section": section, **entry}, ensure_ascii=False, separators=(",", ":")
            )
            if len(dumped) <= budget:
                referenced.append(dumped)
                budget -= len(dumped)
    if referenced:
        lines.append("CURRENT CONTENT OF THE ENTRIES THE INPUT MENTIONS:")
        lines.extend(referenced)
    return "\n".join(lines)


def split_change_requests(
    answers: Sequence[tuple[int, Mapping[str, Any]]],
    profile: Mapping[str, Any],
    target_sections: Sequence[str],
) -> tuple[list[tuple[int, ChangeRequest]], list[tuple[int, Mapping[str, Any]]]]:
    """
    Separate the assistant's (position, answer) pairs into changes to stored
    entries and new entries. An update or delete naming an unknown id is a
    new entry when it has an `item`, else dropped; one outside the target
    sections is dropped.
    """
    sections_by_id = {
        str(entry["_id"]): section
        for section in EMBEDDED_SECTION_NAMES
        for entry in stored_entries(profile, section)
    }
    changes: list[tuple[int, ChangeRequest]] = []
    creates: list[tuple[int, Mapping[str, Any]]] = []
    for index, answer in answers:
        action = str(answer.get("action") or "create").strip().lower()
        item_id = str(answer.get("item_id") or "").strip()
        section = sections_by_id.get(item_id)
        if action in {"update", "delete"} and section is not None:
            if target_sections and section not in target_sections:
                continue
            stored = next(
                entry
                for entry in stored_entries(profile, section)
                if str(entry["_id"]) == item_id
            )
            changes.append(
                (
                    index,
                    ChangeRequest(
                        action=cast(ChangeAction, action),
                        section=cast(ProfileSectionName, section),
                        item_id=item_id,
                        stored=stored,
                        answer=answer,
                    ),
                )
            )
        elif isinstance(answer.get("item"), Mapping):
            creates.append((index, answer))
    return changes, creates


def _is_empty(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, list):
        return all(_is_empty(item) for item in value)
    if isinstance(value, Mapping):
        return all(_is_empty(item) for item in value.values())
    return False


def merge_update(stored: Mapping[str, Any], changes: Mapping[str, Any]) -> dict[str, Any]:
    """
    The stored entry (without `_id`) with the assistant's changed fields: nested
    objects such as localized text merge per key, other values are replaced,
    and empty values never erase stored ones.
    """
    merged = {key: value for key, value in stored.items() if key != "_id"}
    for key, value in changes.items():
        if key == "_id" or _is_empty(value):
            continue
        current = merged.get(key)
        if isinstance(current, Mapping) and isinstance(value, Mapping):
            merged[key] = merge_update(current, value)
        else:
            merged[key] = value
    return merged
