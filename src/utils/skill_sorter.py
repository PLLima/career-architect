"""
Target-language alphabetical sorting helpers for skills, techStackRefs, and spoken languages.
"""

import copy
import unicodedata
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from typing import Any

_LIGATURE_MAP: dict[str, str] = {
    "œ": "oe",
    "æ": "ae",
}

_LANGUAGE_LABELS: dict[str, str] = {
    "en": "English (en)",
    "fr": "French (fr)",
    "pt-br": "Brazilian Portuguese (pt-br)",
}


def normalize_language_code(target_language: str) -> str:
    """Normalizes language codes (e.g., 'pt', 'pt_BR', 'PT-BR' -> 'pt-br')."""
    code = target_language.strip().lower().replace("_", "-")
    if code in ("pt", "pt-br"):
        return "pt-br"
    return code


def locales_to_try(target_language: str) -> list[str]:
    """Where to look for a text: in the target language, its base language, then in English."""
    normalized = normalize_language_code(target_language)
    candidates: list[str] = [normalized]
    if normalized == "pt-br":
        candidates.append("pt")
    elif "-" in normalized:
        candidates.append(normalized.split("-", 1)[0])
    if "en" not in candidates:
        candidates.append("en")
    return candidates


def format_target_language(target_language: str) -> str:
    """Formats a language code into an explicit display label for LLM prompts."""
    normalized = normalize_language_code(target_language)
    return _LANGUAGE_LABELS.get(normalized, normalized)


def get_localized_text(value: Any, target_language: str) -> str:
    """
    Extracts the localized string matching target_language from a LocalizedString dict,
    or returns the string directly if value is already a plain string.
    """
    if isinstance(value, str):
        return value.strip()
    if not isinstance(value, dict):
        return ""

    lowered_map: dict[str, str] = {
        str(k).strip().lower().replace("_", "-"): v.strip()
        for k, v in value.items()
        if isinstance(v, str) and v.strip()
    }
    if not lowered_map:
        return ""

    for key in locales_to_try(target_language):
        if key in lowered_map:
            return lowered_map[key]

    return next(iter(lowered_map.values()))


def localized_sort_key(text: str) -> tuple[str, str, str]:
    """
    Builds an accent-aware, case-insensitive alphabetical sort key using NFKD
    normalization so diacritics (e.g., 'Á', 'É', 'Ç', 'ê') sort alongside their
    base letters in the target language while preserving deterministic tie-breaking.
    """
    cleaned = text.strip()
    normalized = unicodedata.normalize("NFKD", cleaned)
    base_chars = [ch for ch in normalized if not unicodedata.combining(ch)]
    base_folded = "".join(base_chars).casefold()
    for ligature, expansion in _LIGATURE_MAP.items():
        if ligature in base_folded:
            base_folded = base_folded.replace(ligature, expansion)
    return (base_folded, normalized.casefold(), cleaned)


def is_soft_skill_category(category: Any) -> bool:
    """Return True for any soft-skill category tag (`soft_skill`, `Soft Skill`, etc.)."""
    return isinstance(category, str) and "soft" in category.lower()


def _is_soft_skill_category(category: Any) -> bool:
    return is_soft_skill_category(category)


def _skill_group_key(skill: dict[str, Any]) -> tuple[str, str]:
    raw_cat = skill.get("category")
    raw_sub = skill.get("subCategory")
    cat = raw_cat.strip().lower() if isinstance(raw_cat, str) else ""
    sub = raw_sub.strip().lower() if isinstance(raw_sub, str) else ""
    return (cat, sub)


def sort_skills(
    skills: Iterable[dict[str, Any]],
    target_language: str,
) -> list[dict[str, Any]]:
    """
    Sorts skill documents with Hard Skills preceding Soft Skills, grouping entries
    by (category, subCategory) in encounter order and sorting each group in strict
    case-insensitive, accent-aware alphabetical order in target_language.
    """
    skill_list = [s for s in skills if isinstance(s, dict)]
    group_order: dict[tuple[str, str], int] = {}
    for skill in skill_list:
        group = _skill_group_key(skill)
        if group not in group_order:
            group_order[group] = len(group_order)

    return sorted(
        skill_list,
        key=lambda skill: (
            1 if _is_soft_skill_category(skill.get("category")) else 0,
            group_order[_skill_group_key(skill)],
            localized_sort_key(
                get_localized_text(skill.get("name"), target_language)
            ),
        ),
    )


def sort_spoken_languages(
    languages: Iterable[Any],
    target_language: str,
) -> list[Any]:
    """
    Sorts spoken language entries in strict case-insensitive, accent-aware
    alphabetical order in target_language.
    """

    def _entry_key(entry: Any) -> tuple[str, str, str]:
        if isinstance(entry, dict):
            raw_label = entry.get("language")
            if raw_label is None:
                raw_label = entry.get("name")
            return localized_sort_key(get_localized_text(raw_label, target_language))
        return localized_sort_key(get_localized_text(entry, target_language))

    return sorted(languages, key=_entry_key)


def sort_tech_stack_refs(
    tech_stack_refs: Iterable[Any],
    skills_by_id: dict[str, dict[str, Any]],
    target_language: str,
) -> list[Any]:
    """
    Sorts a list of `techStackRefs` (skill IDs, embedded skill dicts, or raw strings)
    so Hard Skills precede Soft Skills and entries within each group are sorted in
    strict case-insensitive, accent-aware alphabetical order in target_language.
    """

    def _ref_key(ref: Any) -> tuple[int, tuple[str, str, str]]:
        if isinstance(ref, dict):
            is_soft = 1 if _is_soft_skill_category(ref.get("category")) else 0
            label = get_localized_text(ref.get("name"), target_language)
            return (is_soft, localized_sort_key(label))

        skill = skills_by_id.get(str(ref))
        if skill is not None:
            is_soft = 1 if _is_soft_skill_category(skill.get("category")) else 0
            label = get_localized_text(skill.get("name"), target_language)
            return (is_soft, localized_sort_key(label))

        return (0, localized_sort_key(str(ref)))

    return sorted(tech_stack_refs, key=_ref_key)


def sort_professional_skills_and_languages(
    professional_data: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """
    Returns a deep copy of professional_data with `skills`, `languages`, and all
    experience/project `techStackRefs` sorted alphabetically in target_language.
    """
    sorted_data: dict[str, Any] = copy.deepcopy(professional_data)

    raw_skills = sorted_data.get("skills")
    skills_by_id: dict[str, dict[str, Any]] = {}
    if isinstance(raw_skills, list):
        sorted_skills = sort_skills(raw_skills, target_language)
        sorted_data["skills"] = sorted_skills
        for skill in sorted_skills:
            if "_id" in skill:
                skills_by_id[str(skill["_id"])] = skill

    raw_languages = sorted_data.get("languages")
    if isinstance(raw_languages, list):
        sorted_data["languages"] = sort_spoken_languages(
            raw_languages, target_language
        )

    for section in ("experiences", "projects", "volunteering"):
        entries = sorted_data.get(section)
        if not isinstance(entries, list):
            continue
        for entry in entries:
            if isinstance(entry, dict) and isinstance(entry.get("techStackRefs"), list):
                entry["techStackRefs"] = sort_tech_stack_refs(
                    entry["techStackRefs"], skills_by_id, target_language
                )

    return sorted_data


@dataclass(frozen=True)
class SkillAuditReport:
    """Read-only consistency audit of MongoDB skills vs `techStackRefs` references."""

    total_skills: int
    hard_skill_count: int
    soft_skill_count: int
    referenced_skill_count: int
    unreferenced_skills: tuple[str, ...]
    dangling_tech_stack_refs: tuple[tuple[str, str], ...]


def _entries_with_skills(
    professional_data: dict[str, Any],
) -> Iterator[tuple[str, dict[str, Any]]]:
    """Every entry that lists its skills, with its section."""
    for section in ("experiences", "projects", "volunteering"):
        entries = professional_data.get(section)
        for entry in entries if isinstance(entries, list) else []:
            if isinstance(entry, dict) and isinstance(entry.get("techStackRefs"), list):
                yield section, entry


def _entry_label(entry: dict[str, Any], target_language: str) -> str:
    """What an entry is called in a report: its first name or title, else its ID."""
    fields = ("title", "name", "company", "organization")
    name = next((entry[field] for field in fields if entry.get(field)), None)
    return get_localized_text(name, target_language) or str(entry.get("_id") or "unknown")


def audit_professional_skills(
    professional_data: dict[str, Any],
    target_language: str = "en",
) -> SkillAuditReport:
    """
    Audit `professionals.skills` against `techStackRefs` across `experiences`,
    `projects`, and `volunteering`, identifying unreferenced DB skills (0 refs)
    and any dangling `techStackRefs` ObjectIds missing from `skills`.
    """
    raw_skills = professional_data.get("skills")
    skills_by_id: dict[str, dict[str, Any]] = {}
    hard_count = 0
    soft_count = 0

    if isinstance(raw_skills, list):
        for entry in raw_skills:
            if not isinstance(entry, dict):
                continue
            if is_soft_skill_category(entry.get("category")):
                soft_count += 1
            else:
                hard_count += 1
            if "_id" in entry:
                skills_by_id[str(entry["_id"])] = entry

    referenced_ids: set[str] = set()
    dangling: list[tuple[str, str]] = []
    for section, entry in _entries_with_skills(professional_data):
        label = _entry_label(entry, target_language)
        for ref_id in map(str, entry["techStackRefs"]):
            if ref_id in skills_by_id:
                referenced_ids.add(ref_id)
            else:
                dangling.append((f"{section}:{label}", ref_id))

    unreferenced = tuple(
        sorted(
            (
                get_localized_text(skill.get("name"), target_language)
                for sid, skill in skills_by_id.items()
                if sid not in referenced_ids
            ),
            key=localized_sort_key,
        )
    )
    return SkillAuditReport(
        total_skills=hard_count + soft_count,
        hard_skill_count=hard_count,
        soft_skill_count=soft_count,
        referenced_skill_count=len(referenced_ids),
        unreferenced_skills=unreferenced,
        dangling_tech_stack_refs=tuple(dangling),
    )
