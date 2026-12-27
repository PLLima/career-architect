"""
What can be read of a plan in any form, such as one that a model wrote or an older version
saved. `resume_plan.py` reads the plans that Python writes, without losing a word.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import replace
from typing import Any

from src.utils.entry_refs import entries_by_ref, with_entry_refs
from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import extract_localized_str
from src.utils.resume_content import ResumeChoice, build_resume_content
from src.utils.resume_plan import write_plan
from src.utils.skill_sorter import normalize_language_code

# A reason link, as blueprints write it: [Why?](#why "...").
WHY_LINK_RE = re.compile(r"\[[^\]\n]*\]\(#why[^\n]*?[\"”]\s*\)")
REASON_RE = re.compile(r"\(#why\s+[\"“](.*)[\"”]\s*\)")
# The title in any of the languages, accents aside.
_ACHIEVEMENTS_TITLE_RE = re.compile(r"achievements|awards|distinctions|conquistas|premios")
_SUMMARY_TITLE_RE = re.compile(r"summary|\bprofil\b|resumo|perfil")
# A line drawn between two sections.
_RULE_RE = re.compile(r"\s*([-*_])(?:\s*\1){2,}\s*")


def _heading_rank(line: str) -> int:
    """1 to 6 for a Markdown heading, 7 for a line that is all bold, 0 for any other line."""
    heading = re.match(r"\s*(?:(#{1,6})\s+\S|\*\*[^*]+\*\*:?\s*$)", line)
    return (len(heading[1]) if heading[1] else 7) if heading else 0


def section_span(lines: list[str], title_re: re.Pattern[str]) -> tuple[int, int] | None:
    """Where the section `title_re` finds starts (its heading) and ends, if it is there."""
    ranks = [_heading_rank(line) for line in lines]
    titled = [i for i, line in enumerate(lines) if ranks[i] and title_re.search(nfkd_key(line))]
    if not titled:
        return None
    # An entry may be called like a section ("UX Experience Lab"): the section's is higher.
    start = min(titled, key=ranks.__getitem__)
    end = next(
        (i for i in range(start + 1, len(lines)) if 0 < ranks[i] <= ranks[start]), len(lines)
    )
    return start, end


def summary_of(blueprint: str) -> str:
    """The text of the blueprint's summary; empty when it has none."""
    lines = blueprint.splitlines()
    span = section_span(lines, _SUMMARY_TITLE_RE)
    if span is None:
        return ""
    start, end = span
    return "\n".join(line for line in lines[start:end][1:] if not _RULE_RE.fullmatch(line)).strip()


def with_stored_achievements(blueprint: str, data: Mapping[str, Any], language: str) -> str:
    """
    A Master CV's blueprint with its achievements as the database words them, as in the other
    languages; each keeps the reason the model gave on its line.
    """
    norm_lang = normalize_language_code(language)
    stored = entries_by_ref(with_entry_refs(data), "achievements")
    lines = blueprint.splitlines()
    span = section_span(lines, _ACHIEVEMENTS_TITLE_RE)
    if span is None or not stored:
        return blueprint
    start, end = span

    def reason(entry: Mapping[str, Any]) -> str:
        event = nfkd_key(extract_localized_str(entry.get("event"), norm_lang))
        links = (
            REASON_RE.search(line)
            for line in lines[start:end]
            if event and event in nfkd_key(line)
        )
        return next((link[1] for link in links if link), "")

    choice = ResumeChoice(
        tuple(stored), reasons={ref: reason(entry) for ref, entry in stored.items()}
    )
    content = build_resume_content(
        data, choice, language=language, strategy="master_cv", cultural_standard="continental"
    )
    section = replace(content, sections=(content.section("achievements"),))
    listed = write_plan(section).splitlines()[2:]
    return "\n".join([*lines[: start + 1], "", *listed, "", *lines[end:]]).strip()
