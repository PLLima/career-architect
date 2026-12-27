"""
What a job posting is compared with: the Career Database in English, as short facts that each
have a code a model can name as proof.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from functools import cached_property
from typing import Any, Final

from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.entry_refs import (
    ENTRY_NAMES,
    entries_by_ref,
    entry_names,
    with_entry_refs,
)
from src.utils.latex_scaffold import extract_localized_str
from src.utils.named_tools import is_in_text, is_listed
from src.utils.shown_skills import linked_skill_ids, prose_of

# What proves that somebody can do something, the strongest proof first.
PROVING_SECTIONS: Final = (
    "experiences", "projects", "education", "volunteering", "achievements", "interests",
    "skills", "languages",
)  # fmt: skip
_SECTION_TITLES: Final[Mapping[str, str]] = {
    "experiences": "WORK EXPERIENCE",
    "projects": "PROJECTS",
    "education": "EDUCATION",
    "volunteering": "VOLUNTEERING",
    "achievements": "ACHIEVEMENTS",
    "interests": "INTERESTS",
    "skills": "SKILLS",
    "languages": "SPOKEN LANGUAGES",
    "focusAreas": "FOCUS AREAS (the work the person looks for, which proves no experience)",
    "location": "LOCATION (where the person lives)",
}
# Written on one line, because they are only names.
_LISTS: Final = frozenset({"skills", "languages"})
# The most entries that are named as proof of one line.
MAX_PROOF: Final = 3


@dataclass(frozen=True)
class Fact:
    """One entry, skill, language, focus area or answer, as it is compared."""

    # Its code in the request only: it moves when an entry is added.
    ref: str
    section: str
    entry_id: str
    # In English, as people know it.
    title: str
    when: str = ""
    # The skills it is linked to.
    skills: tuple[str, ...] = ()
    text: str = ""

    def written(self) -> str:
        """The fact as the model reads it."""
        used = f"Used: {', '.join(self.skills)}." if self.skills else ""
        about = " ".join([used, *self.text.split()]).strip()
        when = f" ({self.when})" if self.when else ""
        return f"[{self.ref}] {self.title}{when}{f': {about}' if about else ''}"

    def content(self) -> list[str]:
        """What it says, without its code and without the order of its texts."""
        texts = sorted(self.text.split("\n"))
        return [self.section, self.title, self.when, *sorted(self.skills), *texts]


@dataclass(frozen=True)
class Career:
    """Everything of the Career Database that a posting is compared with."""

    facts: tuple[Fact, ...]

    @cached_property
    def _keys(self) -> Mapping[str, str]:
        return {
            section: hash_of(sorted(fact.content() for fact in self.facts_of([section])))
            for section in _SECTION_TITLES
        }

    def facts_of(self, sections: Collection[str]) -> list[Fact]:
        """The facts of some sections."""
        return [fact for fact in self.facts if fact.section in sections]

    def key_of(self, sections: Iterable[str]) -> list[str]:
        """Changes with what these sections say, and not with the order of the entries."""
        return [self._keys[section] for section in sorted({*sections} & self._keys.keys())]

    def written(self) -> str:
        """All of it as the model reads it, each section under its title."""
        parts = []
        for section, title in _SECTION_TITLES.items():
            lines = [fact.written() for fact in self.facts_of([section])]
            separator = "; " if section in _LISTS else "\n"
            parts += [f"{title}\n{separator.join(lines)}"] if lines else []
        return "\n\n".join(parts)


def hash_of(value: Any) -> str:
    """A short text that changes with the value."""
    return hashlib.sha256(json.dumps(value, ensure_ascii=False).encode()).hexdigest()


def _period_of(entry: Mapping[str, Any]) -> str:
    """When it was, in words that say what still goes on."""
    issued = entry.get("dateIssued")
    if issued:
        return ", ".join(map(str, issued)) if isinstance(issued, list) else str(issued)
    timeline = entry.get("timeline")
    dates = timeline if isinstance(timeline, Mapping) else {}
    start, end, courses_end = (
        str(dates.get(key) or "") for key in ("startDate", "endDate", "courseworkEndDate")
    )
    period = f"{start} to {end}" if start and end else f"since {start}" if start else end
    return f"{period}, courses until {courses_end}" if courses_end else period


def _is_active(entry: Mapping[str, Any]) -> bool:
    metadata = entry.get("metadata")
    return not isinstance(metadata, Mapping) or metadata.get("isActive") is not False


def _named_facts(
    data: Mapping[str, Any], section: str, prefix: str, name_key: str, text_key: str = ""
) -> list[Fact]:
    """The entries of a section that is no list of work. One that is switched off is left out."""
    entries = data.get(section)
    named = [
        (entry, extract_localized_str(entry.get(name_key), "en"))
        for entry in (entries if isinstance(entries, list) else [])
        if isinstance(entry, dict) and _is_active(entry)
    ]
    return [
        Fact(
            ref=f"{prefix}-{number}",
            section=section,
            entry_id=str(entry.get("_id") or ""),
            title=name,
            text=extract_localized_str(entry.get(text_key), "en").replace("*", ""),
        )
        for number, (entry, name) in enumerate((item for item in named if item[1]), 1)
    ]


def _work_facts(
    data: Mapping[str, Any], section: str, names: Collection[str], skills: Iterable[Fact]
) -> Iterable[Fact]:
    """The entries of a section of work, studies or activities, with the skills they used."""
    described = {*names, "techStackRefs", "dateIssued"}
    for ref, entry in entries_by_ref(data, section).items():
        linked = linked_skill_ids(entry)
        text = prose_of({key: value for key, value in entry.items() if key not in described})
        yield Fact(
            ref=ref,
            section=section,
            entry_id=str(entry.get("_id") or ""),
            title=", ".join(entry_names(section, entry, "en")) or "Untitled",
            when=_period_of(entry),
            skills=tuple(skill.title for skill in skills if skill.entry_id in linked),
            text=text.replace("*", ""),
        )


def read_career(profile: Mapping[str, Any]) -> Career:
    """
    What a posting is compared with, in English: no name, contact, address or picture, and
    nothing that only concerns the website. The focus areas belong to it here, and only here:
    a resume never shows what somebody would like to do.
    """
    data = with_entry_refs(sanitize_professional_data(dict(profile), "master_cv", "en"))
    skills = _named_facts(data, "skills", "skill", "name")
    facts = [
        *skills,
        *_named_facts(data, "languages", "lang", "language", "level"),
        *_named_facts(data, "focusAreas", "focus", "title", "description"),
    ]
    for section, names in ENTRY_NAMES.items():
        facts += _work_facts(data, section, names, skills)
    place = extract_localized_str(data.get("location"), "en")
    if place:
        facts.append(Fact("place", "location", "", place))
    order = list(_SECTION_TITLES)
    return Career(tuple(sorted(facts, key=lambda fact: order.index(fact.section))))


def find_tool(tool: str, career: Career) -> tuple[Fact, ...]:
    """The entries that use a tool, the work before the skill of that name."""
    found = (
        fact
        for fact in career.facts_of(PROVING_SECTIONS)
        if (
            is_listed(tool, [fact.title])
            if fact.section == "skills"
            else is_listed(tool, fact.skills) or is_in_text(tool, f"{fact.title}\n{fact.text}")
        )
    )
    return tuple(found)[:MAX_PROOF]
