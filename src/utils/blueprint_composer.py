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

from src.prompts.local_prompts import get_section_titles
from src.utils.latex_formatting import (
    collect_grouped_skills,
    extract_localized_list,
    format_achievement_dates,
    format_entry_timeline,
    format_spoken_languages,
    format_year_month,
    get_locale_bundle,
    nfkd_key,
)
from src.utils.latex_scaffold import extract_localized_str, normalize_https_url
from src.utils.local_time import local_now
from src.utils.shared_selection import (
    ENTRY_NAMES,
    WHY_LINK_RE,
    LeadBlueprint,
    WrittenParts,
    entries_by_ref,
)
from src.utils.shown_skills import keep_skills
from src.utils.skill_sorter import normalize_language_code

# Each section's link, role and place.
_ENTRY_DETAILS = {
    "education": ("institutionUrl", "degree", "country"),
    "projects": ("url", "", ""),
    "experiences": ("companyUrl", "title", "location"),
    "volunteering": ("organizationUrl", "roleTitle", "location"),
}
_DETAIL_LABELS = {
    "en": ("Role", "Location", "Date"),
    "fr": ("Intitulé", "Lieu", "Date"),
    "pt-br": ("Título", "Local", "Data"),
}
_ONE_PAGE_ORDER = (
    "summary", "education", "skills", "projects", "experiences", "achievements", "interests",
)
_MASTER_ORDER = (
    "summary", "skills", "education", "projects", "experiences", "volunteering",
    "achievements", "interests",
)
_MAX_DEFAULT_INTERESTS = 3
_LATEX_ESCAPE_RE = re.compile(r"\\([&%#_$])")
# The title in any of the languages, accents aside ("Core Competencies" is one of its lines).
_SKILLS_TITLE_RE = re.compile(r"skills|competences\b.*\bl[ai]ng|competencias\b.*\bidiom")
_ACHIEVEMENTS_TITLE_RE = re.compile(r"achievements|awards|distinctions|conquistas|premios")
_SUMMARY_TITLE_RE = re.compile(r"summary|\bprofil\b|resumo|perfil")
# "2026 Airbus & IBM Hackathon" names the "Airbus & IBM Hackathon 2026".
_YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_WORD_RE = re.compile(r"[^\W_]+|&")
# An award or role that is only one of these words names no result ("Selected
# Participant" does), in the three languages, accents aside.
_TOOK_PART = frozenset(
    {"participant", "participante", "participation", "participacao", "attendee", "contestant"}
)


def _plain(latex_text: str) -> str:
    """Text made for LaTeX, as Markdown readers see it."""
    return _LATEX_ESCAPE_RE.sub(r"\1", latex_text).replace("~", "\u00a0")


def _label(text: str, language: str) -> str:
    """A bold label with its colon, which French sets apart with a non-breaking space."""
    return f"**{_plain(text + get_locale_bundle(language).colon)}**"


def _education_date(entry: dict[str, Any], language: str) -> str:
    """`Expected: <next milestone>` for an ongoing degree, `Completed: <end>` otherwise."""
    timeline = entry.get("timeline")
    metadata = entry.get("metadata")
    if not isinstance(timeline, dict):
        return ""
    ends = sorted(
        str(timeline[key]).strip() for key in ("courseworkEndDate", "endDate") if timeline.get(key)
    )
    if not ends:
        return ""
    labels = get_locale_bundle(language).date_labels
    if isinstance(metadata, dict) and metadata.get("ongoing") is True:
        this_month = local_now().strftime("%Y-%m")
        coming = next((end for end in ends if end >= this_month), ends[-1])
        return f"{labels['expected']} {format_year_month(coming, language)}"
    return f"{labels['completed']} {format_year_month(ends[-1], language)}"


def _titled(name: str, raw_url: Any) -> str:
    url, _ = normalize_https_url(str(raw_url or ""))
    return f"[**{name}**]({url})" if url else f"**{name}**"


def _why(written: WrittenParts, ref: str) -> str:
    reason = written.reasons.get(ref, "").replace('"', "'").replace("\\", "")
    return f' [Why?](#why "{reason}")' if reason else ""


def _entry_block(
    section: str, ref: str, entry: dict[str, Any], written: WrittenParts, language: str
) -> str:
    """A project, experience, degree or volunteering role, in the database's own words."""
    url_key, role_key, place_key = _ENTRY_DETAILS[section]
    name = extract_localized_str(entry.get(ENTRY_NAMES[section][0]), language)
    tag = ""
    if section != "education":
        tag = " [TARGET MATCH]" if ref in written.target_matches else " [SECONDARY ENTRY]"
    date = (
        _education_date(entry, language)
        if section == "education"
        else format_entry_timeline(entry.get("timeline"), language)
    )
    details = zip(
        _DETAIL_LABELS.get(language, _DETAIL_LABELS["en"]),
        (
            extract_localized_str(entry.get(role_key), language),
            extract_localized_str(entry.get(place_key), language),
            _plain(date),
        ),
        strict=True,
    )
    bullets = [
        extract_localized_str(entry.get(key), language)
        for key in ("resumeDescription", "briefDescription")
    ] + [
        item
        for key in ("highlights", "detailedDescription")
        for item in extract_localized_list(entry.get(key), language)
    ]
    return "\n".join(
        [
            f"### {_titled(name, entry.get(url_key))}{tag}{_why(written, ref)}",
            " | ".join(f"{_label(label, language)} {value}" for label, value in details if value),
            *(f"- {bullet}" for bullet in dict.fromkeys(bullets) if bullet),
        ]
    )


def _achievement_text(entry: dict[str, Any], language: str) -> str:
    """Event | *award* | issuer (left out when the event names it) | date."""
    event = extract_localized_str(entry.get("event"), language)
    award = extract_localized_str(entry.get("awardOrRole"), language)
    issuer = extract_localized_str(entry.get("issuer"), language)
    parts = [
        _titled(event, entry.get("link")),
        f"*{award}*" if award else "",
        issuer if nfkd_key(issuer) not in nfkd_key(event) else "",
        _plain(format_achievement_dates(entry.get("dateIssued"), language)),
    ]
    return " | ".join(part for part in parts if part)


def _achievement_line(
    ref: str, entry: dict[str, Any], written: WrittenParts, language: str
) -> str:
    return f"- {_achievement_text(entry, language)}{_why(written, ref)}"


def _interest_line(entry: dict[str, Any], language: str) -> str:
    title = extract_localized_str(entry.get("title"), language)
    description = extract_localized_str(entry.get("description"), language)
    return f"- {_label(title, language)} {description}" if description else f"- **{title}**"


def _skill_lines(
    skill_ids: frozenset[str], sanitized: dict[str, Any], language: str, *, include_soft_skills: bool
) -> list[str]:
    """One line per category; `skill_ids` limits them unless soft skills are listed too."""
    skills = sanitized.get("skills")
    if not include_soft_skills:
        skills = keep_skills(skills, skill_ids)
    bundle = get_locale_bundle(language)
    groups = [
        (bundle.skill_labels.get(category, category), ", ".join(names))
        for category, names in collect_grouped_skills(
            skills, language, include_soft_skills=include_soft_skills
        )
    ]
    spoken = format_spoken_languages(sanitized.get("languages"), language)
    if spoken:
        groups.append((bundle.sections["spoken_languages"], _plain(spoken)))
    return [f"- {_label(label, language)} {names}" for label, names in groups]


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


def with_listed_skills(
    blueprint: str, skill_ids: frozenset[str], sanitized: dict[str, Any], language: str
) -> str:
    """The blueprint with its skills section listing these skills, as the database words them."""
    lines = blueprint.splitlines()
    span = section_span(lines, _SKILLS_TITLE_RE)
    listed = _skill_lines(
        skill_ids, sanitized, normalize_language_code(language), include_soft_skills=False
    )
    return _with_body(lines, span, listed) if span and skill_ids and listed else blueprint


def with_listed_achievements(
    blueprint: str, refs: Iterable[str], candidate: dict[str, Any], language: str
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
            WHY_LINK_RE.search(line) for line in section if event and event in nfkd_key(line)
        )
        return next((f" {link[0]}" for link in links if link), "")

    listed = [
        f"- {_achievement_text(offered[ref], norm_lang)}{reason(offered[ref])}"
        for ref in refs
        if ref in offered
    ]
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


def _section_refs(section: str, lead: LeadBlueprint, offered: Iterable[str]) -> list[str]:
    """The chosen refs, or the first stored interests when the first language shows none by rule."""
    if section == "interests" and section not in lead.sections_offered:
        return list(offered)[:_MAX_DEFAULT_INTERESTS]
    return [ref for ref in lead.refs if ref in offered]


def _entry_blocks(
    section: str,
    chosen: dict[str, dict[str, Any]],
    written: WrittenParts,
    language: str,
) -> list[str]:
    if section == "achievements":
        return [_achievement_line(ref, entry, written, language) for ref, entry in chosen.items()]
    if section == "interests":
        return [_interest_line(entry, language) for entry in chosen.values()]
    return [
        f"{_entry_block(section, ref, entry, written, language)}\n" for ref, entry in chosen.items()
    ]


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
    norm_lang = normalize_language_code(language)
    is_master = strategy == "master_cv"
    titles = get_section_titles(norm_lang, master=is_master)
    sections: list[str] = []
    for section in _MASTER_ORDER if is_master else _ONE_PAGE_ORDER:
        if section == "summary":
            blocks = [written.summary]
        elif section == "skills":
            blocks = _skill_lines(
                lead.skill_ids, sanitized, norm_lang, include_soft_skills=is_master
            )
        else:
            offered = entries_by_ref(candidate, section)
            chosen = {ref: offered[ref] for ref in _section_refs(section, lead, offered)}
            blocks = _entry_blocks(section, chosen, written, norm_lang)
        if blocks:
            sections.append(f"## {titles[section]}\n\n" + "\n".join(blocks).strip())
    return "\n\n".join(sections)
