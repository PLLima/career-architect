"""
The entries of a saved resume, so that the next one can keep them.

A saved one-page resume remembers the entries it shows by their `_id`, because a `ref` is
only a position in a list, which moves when an entry is added. A Generalist Online Resume
also remembers the About text its summary was written from: making it again can then change
nothing but the texts that changed in the Career Database.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from bson import ObjectId

from src.prompts.local_prompts import get_section_titles
from src.utils.entry_refs import ENTRY_NAMES, entry_names
from src.utils.fact_checks import unsourced_numbers
from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import extract_localized_str
from src.utils.plan_text import REASON_RE, WHY_LINK_RE, section_span, summary_of
from src.utils.resume_content import ResumeChoice
from src.utils.shared_selection import EarlierResume, KeptEntry, SavedPlan
from src.utils.shown_skills import prose_of
from src.utils.skill_sorter import normalize_language_code

# The one resume whose entries are chosen again for no reason but a corrected text: a
# Master CV holds every entry, and the others answer to one posting or event.
KEEPING_STRATEGY = "generalist_online_resume"
# Sections whose entries are single bullets; the others start with a title line.
_LISTED_SECTIONS = frozenset({"achievements", "interests"})
# The line of an entry, and not the one below it with its role, place and date.
_ENTRY_LINE_RE = re.compile(r"\s*#|.*\(#why")
_LATEX_COMMAND_RE = re.compile(r"\\[a-zA-Z]+\*?")
# Where the oldest resumes, saved before the app wrote them, list their entries.
_OLDEST_LISTS = {
    "includedEducationIds": "education",
    "includedProjectIds": "projects",
    "includedExperienceIds": "experiences",
    "includedVolunteeringIds": "volunteering",
    "includedAchievementIds": "achievements",
    "includedInterestIds": "interests",
}


def _entries_by_id(data: Mapping[str, Any], section: str) -> dict[str, dict[str, Any]]:
    entries = data.get(section)
    return {
        str(entry["_id"]): entry
        for entry in (entries if isinstance(entries, list) else [])
        if isinstance(entry, dict) and entry.get("_id")
    }


def _title_lines(blueprint: str, section: str, language: str) -> list[tuple[str, str]]:
    """The lines of a section that name an entry, each with the line of details under it."""
    lines = blueprint.splitlines()
    titles = {get_section_titles(language, master=master)[section] for master in (False, True)}
    span = section_span(lines, re.compile("|".join(re.escape(nfkd_key(t)) for t in titles)))
    if span is None:
        return []
    start, end = span
    body = [line for line in lines[start:end][1:] if line.strip()]
    return [
        (line, f"{line}\n{below}")
        for line, below in zip(body, [*body[1:], ""], strict=False)
        if section in _LISTED_SECTIONS or "(#why" in line or not line.lstrip().startswith("- ")
    ]


def _names_of(
    section: str, stored: Mapping[str, dict[str, Any]], saved: Sequence[KeptEntry], language: str
) -> dict[str, list[list[str]]]:
    """
    What each entry of a section is called: its title and its degree or role as they are now,
    then with the title it was `saved` with, because it may have been renamed or deleted since.
    """
    names = {
        entry_id: [[nfkd_key(name) for name in entry_names(section, entry, language)]]
        for entry_id, entry in stored.items()
    }
    for entry in saved:
        if entry.section == section and entry.title:
            called = names.setdefault(entry.entry_id, [])
            called.append([nfkd_key(entry.title), *(called[0][1:] if called else [])])
    return {entry_id: list(filter(None, called)) for entry_id, called in names.items()}


def _named_on(line: str, with_details: str, names: Mapping[str, list[list[str]]]) -> str:
    """
    The entry whose title is on a line; empty when there is none. Entries that share a title,
    as two positions at one company do, also need their other names below it.
    """
    line_key, details_key = nfkd_key(WHY_LINK_RE.sub("", line)), nfkd_key(with_details)
    titles = [title for called in names.values() for title in {keys[0] for keys in called}]
    # A title may hold a shorter one ("Chess" in "Chess Engine"), so the longest names win. Of
    # two that are the same, the saved one does: another entry may be called like that by now.
    found = [
        (sum(len(name) for name in keys if name in details_key), position, entry_id)
        for entry_id, called in names.items()
        for position, keys in enumerate(called)
        if keys[0] in line_key
        if titles.count(keys[0]) == 1 or all(name in details_key for name in keys)
    ]
    return max(found, key=lambda match: match[:2], default=(0, 0, ""))[2]


def shown_entries(
    blueprint: str, data: Mapping[str, Any], language: str, saved: Sequence[KeptEntry] = ()
) -> dict[str, tuple[str, str]]:
    """
    The entries a blueprint shows, by `_id`: the section of each, and its title line. Those
    that it is known to show (`saved`) are also found when they were renamed since.
    """
    norm_lang = normalize_language_code(language)
    shown: dict[str, tuple[str, str]] = {}
    for section in ENTRY_NAMES:
        names = _names_of(section, _entries_by_id(data, section), saved, norm_lang)
        unnamed: list[str] = []
        for line, with_details in _title_lines(blueprint, section, norm_lang):
            entry_id = _named_on(line, with_details, names)
            if entry_id:
                shown.setdefault(entry_id, (section, line))
            elif section in _LISTED_SECTIONS or _ENTRY_LINE_RE.match(line):
                unnamed.append(line)
        left = [e.entry_id for e in saved if e.section == section and e.entry_id not in shown]
        # One line and one entry left belong together; with more of them, nobody can tell.
        if len(unnamed) == len(left) == 1:
            shown[left[0]] = (section, unnamed[0])
    return shown


def _about(data: Mapping[str, Any], language: str) -> str:
    texts = data.get("i18n_strings")
    about = texts.get("about") if isinstance(texts, Mapping) else None
    return extract_localized_str(about, normalize_language_code(language))


def _stored_entries(profile: Mapping[str, Any], entry_ids: set[str]) -> list[KeptEntry]:
    """The entries with these `_id`s that the Career Database still has."""
    return [
        KeptEntry(entry_id, section, extract_localized_str(entry.get(names[0]), "en"))
        for section, names in ENTRY_NAMES.items()
        for entry_id, entry in _entries_by_id(profile, section).items()
        if entry_id in entry_ids
    ]


def _letters_of(text: str) -> str:
    """The letters and digits of a text alone, however its page sets quotes, accents or dashes."""
    return re.sub(r"[\W_]+", "", nfkd_key(_LATEX_COMMAND_RE.sub("", text)))


def _missing_on_page(
    named: Mapping[str, tuple[str, str]], page: str, profile: Mapping[str, Any], language: str
) -> set[str]:
    """
    The entries `named` by a plan that its page does not show: a model that repairs a page
    leaves some out to make it fit, and so does somebody who edits its LaTeX.
    """
    text, norm_lang = _letters_of(page), normalize_language_code(language)
    names = {
        entry_id: [
            _letters_of(name)
            for name in entry_names(section, _entries_by_id(profile, section)[entry_id], norm_lang)
        ]
        for entry_id, (section, _) in named.items()
    }
    titles = [title for title, *_ in names.values()]
    return {
        entry_id
        for entry_id, keys in names.items()
        # Two positions at one company are told apart by what they are called below it.
        if any(key not in text for key in (keys if titles.count(keys[0]) > 1 else keys[:1]))
    }


@dataclass(frozen=True)
class WrittenResume:
    """A resume as it is saved: its plan, the LaTeX of its page, and their language."""

    blueprint: str
    latex: str
    language: str


def choice_to_store(
    profile: Mapping[str, Any],
    strategy: str,
    resume: WrittenResume,
    entry_ids: Sequence[str] = (),
) -> dict[str, Any]:
    """
    What a saved one-page resume remembers of its choice: the entries on its page. They are
    those of `entry_ids`, or of its plan when that was edited by hand since they were chosen,
    without those that the plan names and the page does not show.
    """
    language = resume.language
    named = shown_entries(resume.blueprint, profile, language)
    missing = _missing_on_page(named, resume.latex, profile, language)
    entries = _stored_entries(profile, (set(entry_ids) or set(named)) - missing)
    choice: dict[str, Any] = {
        "entries": [
            {"section": entry.section, "id": entry.entry_id, "title": entry.title}
            for entry in entries
        ]
    }
    if strategy == KEEPING_STRATEGY:
        choice["about"] = _about(profile, language)
    return choice


def saved_entries(record: Mapping[str, Any], profile: Mapping[str, Any]) -> list[KeptEntry]:
    """
    The entries that any saved resume shows. One saved before choices were kept lists them in
    another form, or only names them in its text.
    """
    choice = record.get("resumeChoice")
    stored = choice.get("entries") if isinstance(choice, Mapping) else None
    if isinstance(stored, list):
        return [
            KeptEntry(str(entry["id"]), str(entry["section"]), str(entry.get("title") or ""))
            for entry in stored
            if isinstance(entry, Mapping) and entry.get("id") and entry.get("section")
        ]
    lists = record.get("contentRefs")
    listed = {
        str(entry_id): section
        for name, section in _OLDEST_LISTS.items()
        if isinstance(lists, Mapping) and isinstance(lists.get(name), list)
        for entry_id in lists[name]
    }
    if listed:
        stored = {entry.entry_id: entry for entry in _stored_entries(profile, set(listed))}
        # One that was deleted since is only known by its number.
        return [
            stored.get(entry_id) or KeptEntry(entry_id, section, "An entry without a saved name")
            for entry_id, section in listed.items()
        ]
    named = shown_entries(_blueprint_of(record), profile, _language_of(record))
    return _stored_entries(profile, set(named))


def still_stored(
    entries: Sequence[KeptEntry], profile: Mapping[str, Any]
) -> tuple[KeptEntry, ...]:
    """Those of the entries that the Career Database still has."""
    return tuple(
        entry
        for entry in entries
        if entry.section in ENTRY_NAMES and entry.entry_id in _entries_by_id(profile, entry.section)
    )


def shows_work(entries: Sequence[KeptEntry]) -> bool:
    """Whether a project or an experience is among them, without which a resume shows nothing."""
    return any(entry.section in {"projects", "experiences"} for entry in entries)


def _blueprint_of(record: Mapping[str, Any]) -> str:
    output = record.get("finalOutput")
    return str(output.get("latexPromptContext") or "") if isinstance(output, Mapping) else ""


def _metadata_of(record: Mapping[str, Any], key: str) -> str:
    metadata = record.get("metadata")
    return str(metadata.get(key) or "") if isinstance(metadata, Mapping) else ""


def _language_of(record: Mapping[str, Any]) -> str:
    return normalize_language_code(_metadata_of(record, "targetLanguage") or "en")


def facts_of(profile: Mapping[str, Any]) -> str:
    """Every text and date of the profile, to check what a summary claims."""
    dates = [
        str(entry.get("timeline"))
        for section in ENTRY_NAMES
        for entry in _entries_by_id(profile, section).values()
    ]
    return "\n".join([prose_of(profile), *dates])


def _stored_after(entry_id: str, moment: datetime) -> bool:
    """An `ObjectId` holds the date it was made; another kind of id tells nothing."""
    return ObjectId.is_valid(entry_id) and ObjectId(entry_id).generation_time > moment


def _added_since(profile: Mapping[str, Any], saved_at: str, kept: set[str]) -> list[KeptEntry]:
    """The entries stored after the resume was saved."""
    try:
        saved = datetime.fromisoformat(saved_at)
    except ValueError:
        return []
    saved = saved if saved.tzinfo else saved.replace(tzinfo=UTC)
    return [
        KeptEntry(entry_id, section, extract_localized_str(entry.get(names[0]), "en"))
        for section, names in ENTRY_NAMES.items()
        if section not in {"interests", "volunteering"}
        for entry_id, entry in _entries_by_id(profile, section).items()
        if entry_id not in kept and _stored_after(entry_id, saved)
    ]


def _compared(entries: Sequence[KeptEntry]) -> frozenset[str]:
    """The entries that make two languages the same resume: only some of them show interests."""
    return frozenset(entry.entry_id for entry in entries if entry.section != "interests")


def read_earlier_resume(
    records: Sequence[Mapping[str, Any]], profile: Mapping[str, Any]
) -> EarlierResume | None:
    """
    The latest saved resume (`records`, newest first, one per language) as the next one can
    keep it, or None when there is none with a project or an experience still stored.
    """
    if not records:
        return None
    shown = [saved_entries(record, profile) for record in records]
    chosen = shown[0]
    entries = still_stored(chosen, profile)
    if not shows_work(entries):
        return None
    same = [
        (record, SavedPlan(_blueprint_of(record), tuple(its_entries)))
        for record, its_entries in zip(records, shown, strict=True)
        if _compared(its_entries) == _compared(chosen) and summary_of(_blueprint_of(record))
    ]
    facts = facts_of(profile)

    def still_holds(record: Mapping[str, Any], plan: SavedPlan) -> bool:
        choice = record.get("resumeChoice")
        told = choice.get("about") if isinstance(choice, Mapping) else None
        return told == _about(profile, _language_of(record)) and not unsourced_numbers(
            summary_of(plan.text), facts
        )

    # The languages translate one another: one summary to correct means all of them.
    summary_kept = bool(same) and all(still_holds(*saved) for saved in same)
    saved_at = _metadata_of(records[0], "generatedAt")
    return EarlierResume(
        saved_at=saved_at,
        entries=entries,
        removed=tuple(entry.title for entry in chosen if entry not in entries),
        added=tuple(_added_since(profile, saved_at, {entry.entry_id for entry in entries})),
        plans={_language_of(record): plan for record, plan in reversed(same)},
        summary_kept=summary_kept,
    )


def written_choice(
    plan: SavedPlan, data: Mapping[str, Any], language: str, refs: Mapping[str, str]
) -> ResumeChoice:
    """
    What a plan in any form says about the entries of `refs` (`_id` to `ref`): its summary,
    reasons and tags; a reason with a number the profile no longer holds is left out.
    """
    lines = {
        refs[entry_id]: line
        for entry_id, (_, line) in shown_entries(plan.text, data, language, plan.entries).items()
        if entry_id in refs
    }
    facts = facts_of(data)
    reasons = {ref: match[1] for ref, line in lines.items() if (match := REASON_RE.search(line))}
    return ResumeChoice(
        refs=tuple(refs.values()),
        summary=summary_of(plan.text),
        reasons={
            ref: reason for ref, reason in reasons.items() if not unsourced_numbers(reason, facts)
        },
        target_matches=frozenset(ref for ref, line in lines.items() if "[TARGET MATCH]" in line),
    )
