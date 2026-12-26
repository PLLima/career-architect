"""
The blueprint of a resume's other languages: the entries the first language chose,
in the Career Database's own words, with the translated summary and reasons.

The first language's lists come from here too: its skills, and its achievements as
the database words them, without those that another section already tells.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import replace
from typing import Any

from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import extract_localized_str
from src.utils.resume_content import ResumeChoice, build_resume_content
from src.utils.resume_plan import write_plan
from src.utils.shared_selection import (
    WHY_LINK_RE,
    LeadBlueprint,
    WrittenParts,
    entries_by_ref,
)
from src.utils.skill_sorter import normalize_language_code

# The title in any of the languages, accents aside ("Core Competencies" is one of its lines).
_SKILLS_TITLE_RE = re.compile(r"skills|competences\b.*\bl[ai]ng|competencias\b.*\bidiom")
_ACHIEVEMENTS_TITLE_RE = re.compile(r"achievements|awards|distinctions|conquistas|premios")
_SUMMARY_TITLE_RE = re.compile(r"summary|\bprofil\b|resumo|perfil")
# "2026 Airbus & IBM Hackathon" names the "Airbus & IBM Hackathon 2026".
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_REASON_RE = re.compile(r"\(#why\s+[\"“](.*)[\"”]\s*\)")
_WORD_RE = re.compile(r"[^\W_]+|&")
# An award or role that is only one of these words names no result ("Selected
# Participant" does), in the three languages, accents aside.
_TOOK_PART = frozenset(
    {"participant", "participante", "participation", "participacao", "attendee", "contestant"}
)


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


def _with_body(lines: list[str], span: tuple[int, int], listed: list[str]) -> str:
    """The blueprint's lines with the body of the section at `span` replaced by `listed`."""
    start, end = span
    return "\n".join([*lines[: start + 1], "", *listed, "", *lines[end:]]).strip()


def summary_of(blueprint: str) -> str:
    """The text of the blueprint's summary; empty when it has none."""
    lines = blueprint.splitlines()
    span = section_span(lines, _SUMMARY_TITLE_RE)
    if span is None:
        return ""
    start, end = span
    return "\n".join(lines[start:end][1:]).strip()


def _section_lines(
    name: str, choice: ResumeChoice, sanitized: dict[str, Any], language: str
) -> list[str]:
    """The lines of one section of a one-page resume, without its title."""
    content = build_resume_content(
        sanitized,
        choice,
        language=language,
        strategy="targeted_resume",
        cultural_standard="anglo_saxon",
    )
    section = content.section(name)
    return write_plan(replace(content, sections=(section,))).splitlines()[2:] if section else []


def with_listed_skills(
    blueprint: str, skill_ids: frozenset[str], sanitized: dict[str, Any], language: str
) -> str:
    """The blueprint with its skills section listing these skills, as the database words them."""
    lines = blueprint.splitlines()
    span = section_span(lines, _SKILLS_TITLE_RE)
    listed = _section_lines("skills", ResumeChoice(skill_ids=skill_ids), sanitized, language)
    return _with_body(lines, span, listed) if span and skill_ids and listed else blueprint


def with_listed_achievements(
    blueprint: str,
    refs: Iterable[str],
    candidate: dict[str, Any],
    sanitized: dict[str, Any],
    language: str,
) -> str:
    """
    The blueprint with its chosen achievements as the database words them, as in
    the other languages; each keeps the reason the model gave on its line.
    """
    norm_lang = normalize_language_code(language)
    offered = entries_by_ref(candidate, "achievements")
    lines = blueprint.splitlines()
    span = section_span(lines, _ACHIEVEMENTS_TITLE_RE)
    if span is None:
        return blueprint
    start, end = span
    section = lines[start:end]

    def reason(entry: dict[str, Any]) -> str:
        event = nfkd_key(extract_localized_str(entry.get("event"), norm_lang))
        links = (
            _REASON_RE.search(line) for line in section if event and event in nfkd_key(line)
        )
        return next((link[1] for link in links if link), "")

    chosen = [ref for ref in refs if ref in offered]
    choice = ResumeChoice(tuple(chosen), reasons={ref: reason(offered[ref]) for ref in chosen})
    listed = _section_lines("achievements", choice, sanitized, language) if chosen else []
    return _with_body(lines, span, listed) if listed else blueprint


def _words(text: str) -> str:
    """The words a reader sees, for comparing names: no case, accents, emphasis, years or reasons."""
    shown = _YEAR_RE.sub(" ", nfkd_key(WHY_LINK_RE.sub(" ", text)))
    return " ".join(_WORD_RE.findall(shown))


def _without_achievements(blueprint: str) -> str:
    lines = blueprint.splitlines()
    start, end = section_span(lines, _ACHIEVEMENTS_TITLE_RE) or (len(lines), len(lines))
    return "\n".join(lines[:start] + lines[end:]).strip()


def _told_elsewhere(
    lead: LeadBlueprint, offered: dict[str, dict[str, Any]], language: str
) -> set[str]:
    """The offered achievements whose event another section of the blueprint already names."""
    elsewhere = f" {_words(_without_achievements(lead.text))} "
    events = {
        ref: _words(extract_localized_str(entry.get("event"), language))
        for ref, entry in offered.items()
    }
    return {ref for ref, event in events.items() if event and f" {event} " in elsewhere}


def without_told_achievements(
    lead: LeadBlueprint, candidate: dict[str, Any], language: str
) -> LeadBlueprint:
    """
    The choice without the achievements whose event another section already names,
    as a project built for a hackathon or a degree that won a scholarship does; the
    section goes when none is left.
    """
    offered = entries_by_ref(candidate, "achievements")
    told = _told_elsewhere(lead, offered, normalize_language_code(language)) & set(lead.refs)
    if not told:
        return lead
    refs = tuple(ref for ref in lead.refs if ref not in told)
    text = lead.text if offered.keys() & set(refs) else _without_achievements(lead.text)
    titles = {ref: title for ref, title in lead.titles.items() if ref not in told}
    return replace(lead, text=text, refs=refs, titles=titles)


def _only_took_part(entry: dict[str, Any], language: str) -> bool:
    """
    Whether an achievement has no result to show: what its owner says, or else an award
    or role that is nothing but "Participant".
    """
    metadata = entry.get("metadata")
    outcome = metadata.get("outcome") if isinstance(metadata, dict) else ""
    if outcome:
        return bool(outcome == "participation")
    return _words(extract_localized_str(entry.get("awardOrRole"), language)) in _TOOK_PART


def with_results_first(
    lead: LeadBlueprint, candidate: dict[str, Any], language: str
) -> LeadBlueprint:
    """
    The choice with each achievement that only says the person took part replaced by the
    latest one with a result, unless the resume tells it already; it stays when none is left.
    """
    norm_lang = normalize_language_code(language)
    offered = entries_by_ref(candidate, "achievements")
    chosen = [ref for ref in lead.refs if ref in offered]
    weak = [ref for ref in chosen if _only_took_part(offered[ref], norm_lang)]
    if not weak:
        return lead
    passed_over = set(chosen) | _told_elsewhere(lead, offered, norm_lang)
    with_result = [
        ref
        for ref, entry in offered.items()
        if ref not in passed_over and not _only_took_part(entry, norm_lang)
    ]
    # Entries are offered newest first: the oldest participation goes first.
    new_for_old = dict(zip(reversed(weak), with_result, strict=False))
    if not new_for_old:
        return lead
    kept = {new_for_old.get(ref, ref) for ref in chosen}
    in_order = iter(ref for ref in offered if ref in kept)
    refs = tuple(next(in_order) if ref in offered else ref for ref in lead.refs)
    titles = {ref: title for ref, title in lead.titles.items() if ref not in new_for_old} | {
        ref: extract_localized_str(offered[ref].get("event"), norm_lang)
        for ref in new_for_old.values()
    }
    return replace(lead, refs=refs, titles=titles)


def compose_blueprint(
    lead: LeadBlueprint,
    written: WrittenParts,
    candidate: dict[str, Any],
    sanitized: dict[str, Any],
    *,
    language: str,
    strategy: str,
) -> str:
    """The blueprint of another language: the same entries, in the database's own words."""
    choice = ResumeChoice(
        refs=lead.refs,
        target_matches=written.target_matches,
        reasons=written.reasons,
        summary=written.summary,
        skill_ids=lead.skill_ids,
    )
    standard = "continental" if entries_by_ref(candidate, "interests") else "anglo_saxon"
    return write_plan(
        build_resume_content(
            sanitized, choice, language=language, strategy=strategy, cultural_standard=standard
        )
    )
