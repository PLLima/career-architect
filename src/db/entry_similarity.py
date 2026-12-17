"""
Find Career Database entries that duplicate, or closely resemble, one being added.

Each section is identified by its label fields (a project's name, an
experience's title *and* company, ...). Labels are compared across every
locale after folding case, accents and punctuation, so "Moteur de Risque" in
French still matches an English-only "Moteur de risque". For projects and
achievements a shared link is enough on its own.

An entry is *identical* when its content is the same once display-only
metadata (`displayOrder`, `priorityScore`, `showOnWebsite`, `isActive`),
whitespace and empty values are ignored.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

SIMILARITY_THRESHOLD = 0.8
MAX_MATCHES = 5
_LINK_MATCH_SCORE = 0.95
_DISPLAY_ONLY_METADATA = frozenset({"displayOrder", "priorityScore", "showOnWebsite", "isActive"})
_UNORDERED_LISTS = frozenset({"techStackRefs"})
_LOCALE_PREFERENCE = ("en", "fr", "pt-br")

# Label fields that together identify an entry, and its link field (if a
# shared link alone means "the same entry").
SECTION_IDENTITY: dict[str, tuple[tuple[str, ...], str | None]] = {
    "focusAreas": (("title",), None),
    "skills": (("name",), None),
    "languages": (("language",), None),
    "experiences": (("title", "company"), None),
    "education": (("degree", "institution"), None),
    "projects": (("name",), "url"),
    "volunteering": (("roleTitle", "organization"), None),
    "achievements": (("awardOrRole", "event"), "link"),
    "interests": (("title",), None),
}


@dataclass(frozen=True)
class SimilarEntry:
    """A stored entry resembling the one being added."""

    item_id: str
    label: str
    score: float
    identical: bool


def fold_text(text: str) -> str:
    """Lowercase, strip accents and collapse punctuation/whitespace."""
    decomposed = unicodedata.normalize("NFKD", text)
    no_accents = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"[\W_]+", " ", no_accents.casefold()).strip()


def _localized_values(value: Any) -> list[str]:
    if isinstance(value, Mapping):
        values = [str(v) for v in value.values() if isinstance(v, str)]
    elif isinstance(value, str):
        values = [value]
    else:
        values = []
    return [folded for folded in (fold_text(v) for v in values) if folded]


def identity_texts(section: str, item: Mapping[str, Any]) -> list[str]:
    """The entry's identifying values (e.g. a project's name), folded, in every language."""
    fields, _ = SECTION_IDENTITY.get(section, ((), None))
    return [text for field in fields for text in _localized_values(item.get(field))]


def _field_similarity(new_value: Any, stored_value: Any) -> float | None:
    """Best match between any locale of each side, or None when one is empty."""
    new_texts = _localized_values(new_value)
    stored_texts = _localized_values(stored_value)
    if not new_texts or not stored_texts:
        return None
    return max(
        SequenceMatcher(None, a, b).ratio() for a in new_texts for b in stored_texts
    )


def normalize_link(raw: Any) -> str:
    """Comparable link: no scheme, `www.` or trailing slash, case-folded."""
    if not isinstance(raw, str):
        return ""
    link = re.sub(r"^[a-z]+://", "", raw.strip().casefold())
    link = re.sub(r"^www\.", "", link)
    return link.rstrip("/")


def label_similarity(section: str, new_item: Mapping[str, Any], stored: Mapping[str, Any]) -> float:
    """
    How alike two entries' identities are (0-1): the weakest of their label
    fields, so an experience needs both title and company to match.
    """
    fields, link_field = SECTION_IDENTITY[section]
    scores = [
        score
        for score in (_field_similarity(new_item.get(f), stored.get(f)) for f in fields)
        if score is not None
    ]
    score = min(scores) if scores else 0.0
    if link_field:
        link = normalize_link(new_item.get(link_field))
        if link and link == normalize_link(stored.get(link_field)):
            score = max(score, _LINK_MATCH_SCORE)
    return score


def _canonical(value: Any, *, key: str = "") -> Any:
    """Comparable form of an entry: no ids, display metadata or empty values."""
    if isinstance(value, Mapping):
        cleaned = {}
        for child_key, child in value.items():
            if child_key == "_id" or (key == "metadata" and child_key in _DISPLAY_ONLY_METADATA):
                continue
            canonical = _canonical(child, key=str(child_key))
            if canonical not in (None, "", [], {}):
                cleaned[str(child_key)] = canonical
        return cleaned
    if isinstance(value, list):
        items = [c for c in (_canonical(v) for v in value) if c not in (None, "", [], {})]
        return sorted(items, key=repr) if key in _UNORDERED_LISTS else items
    if isinstance(value, str):
        return " ".join(value.split())
    return value


def entries_identical(new_item: Mapping[str, Any], stored: Mapping[str, Any]) -> bool:
    """Whether two entries hold the same content."""
    return bool(_canonical(new_item, key="")) and _canonical(new_item) == _canonical(stored)


def entry_label(section: str, item: Mapping[str, Any]) -> str:
    """Human-readable label, e.g. "Software Engineer · Acme" (English first)."""
    fields, _ = SECTION_IDENTITY[section]
    parts: list[str] = []
    for field in fields:
        value = item.get(field)
        text = ""
        if isinstance(value, Mapping):
            ordered = [value.get(loc) for loc in _LOCALE_PREFERENCE] + list(value.values())
            text = next((v.strip() for v in ordered if isinstance(v, str) and v.strip()), "")
        elif isinstance(value, str):
            text = value.strip()
        if text:
            parts.append(text)
    return " · ".join(parts) or str(item.get("_id") or "Untitled entry")


def find_similar_entries(
    section: str,
    new_item: Mapping[str, Any],
    stored_items: Iterable[Any],
    *,
    exclude_id: str | None = None,
) -> list[SimilarEntry]:
    """Stored entries identical or similar to `new_item`, best match first."""
    excluded = (exclude_id or "").strip()
    matches: list[SimilarEntry] = []
    for stored in stored_items:
        if not isinstance(stored, Mapping):
            continue
        stored_id = str(stored.get("_id") or "")
        if excluded and stored_id == excluded:
            continue
        identical = entries_identical(new_item, stored)
        score = 1.0 if identical else label_similarity(section, new_item, stored)
        if identical or score >= SIMILARITY_THRESHOLD:
            matches.append(
                SimilarEntry(
                    item_id=stored_id,
                    label=entry_label(section, stored),
                    score=round(score, 3),
                    identical=identical,
                )
            )
    matches.sort(key=lambda match: (match.identical, match.score), reverse=True)
    return matches[:MAX_MATCHES]
