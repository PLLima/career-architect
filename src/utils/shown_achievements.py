"""
The achievements a one-page resume lists: those with a result, and none that another part of
the page already tells.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from typing import Any

from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import extract_localized_str

# "2026 Airbus & IBM Hackathon" names the "Airbus & IBM Hackathon 2026".
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_WORD_RE = re.compile(r"[^\W_]+|&")
# An award or role that is only one of these words names no result ("Selected
# Participant" does), in the three languages, accents aside.
_TOOK_PART = frozenset(
    {"participant", "participante", "participation", "participacao", "attendee", "contestant"}
)


def _words(text: str) -> str:
    """The words a reader sees, to compare names: no case, accents, emphasis or years."""
    return " ".join(_WORD_RE.findall(_YEAR_RE.sub(" ", nfkd_key(text))))


def only_took_part(entry: Mapping[str, Any], language: str) -> bool:
    """
    Whether an achievement has no result to show: what its owner says, or else an award
    or role that is nothing but "Participant".
    """
    metadata = entry.get("metadata")
    outcome = metadata.get("outcome") if isinstance(metadata, dict) else ""
    if outcome:
        return bool(outcome == "participation")
    return _words(extract_localized_str(entry.get("awardOrRole"), language)) in _TOOK_PART


def _told_on(page_text: str, offered: Mapping[str, dict[str, Any]], language: str) -> set[str]:
    page = f" {_words(page_text)} "
    events = {
        ref: _words(extract_localized_str(entry.get("event"), language))
        for ref, entry in offered.items()
    }
    return {ref for ref, event in events.items() if event and f" {event} " in page}


def without_told(
    chosen: Sequence[str], offered: Mapping[str, dict[str, Any]], page_text: str, language: str
) -> list[str]:
    """
    The achievements, by `ref`, without those whose event the rest of the page names, as a
    project built for a hackathon or a degree that won a scholarship does.
    """
    told = _told_on(page_text, offered, language)
    return [ref for ref in chosen if ref not in told]


def with_results_first(
    chosen: Sequence[str], offered: Mapping[str, dict[str, Any]], page_text: str, language: str
) -> list[str]:
    """
    The achievements, by `ref`, where one that only says the person took part gives its place
    to the latest one with a result that the page does not tell yet; it stays when there is
    none. `offered` lists them newest first, and the oldest participation goes first.
    """
    weak = [ref for ref in offered if ref in chosen and only_took_part(offered[ref], language)]
    passed_over = {*chosen, *_told_on(page_text, offered, language)}
    results = [
        ref
        for ref, entry in offered.items()
        if ref not in passed_over and not only_took_part(entry, language)
    ]
    better = dict(zip(reversed(weak), results, strict=False))
    return [better.get(ref, ref) for ref in chosen]
