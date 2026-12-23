"""
One choice of entries for a resume written in several languages.

The Reasoner chooses the entries once, in the first language. The other languages
take the same entries from the Career Database, so only the summary and the
reasons are translated, and no language can end up with other entries.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal

from src.utils.fact_checks import unsourced_numbers
from src.utils.latex_formatting import entry_sort_date, nfkd_key
from src.utils.latex_scaffold import extract_localized_str
from src.utils.skill_sorter import is_soft_skill_category

SELECTION_RECORD_RULE = (
    "SELECTION RECORD (MANDATORY): every entry of the Candidate JSON has a `ref`. End your "
    "answer with one last line, `<!-- selection: edu-1, proj-3, exp-2 -->`, listing the "
    "`ref` of every entry you included. NEVER write a `ref` anywhere else."
)

_REF_PREFIXES = {
    "education": "edu",
    "projects": "proj",
    "experiences": "exp",
    "volunteering": "vol",
    "achievements": "award",
    "interests": "int",
}
# The texts that tell an entry from the others of its section, its title first.
ENTRY_NAMES = {
    "education": ("institution", "degree"),
    "projects": ("name",),
    "experiences": ("company", "title"),
    "volunteering": ("organization", "roleTitle"),
    "achievements": ("event",),
    "interests": ("title",),
}
_REF = r"(?:edu|proj|exp|vol|award|int)-\d+"
_RECORD_RE = re.compile(
    rf"^[^\w\n]*selection[^\w\n]*(?P<refs>(?:{_REF}\b[^\w\n]*)+)$", re.IGNORECASE | re.MULTILINE
)
_REF_RE = re.compile(_REF, re.IGNORECASE)
_LOOSE_REF_RE = re.compile(rf"[ \t]*[(\[`]+(?:ref:?\s*)?{_REF}[)\]`]+", re.IGNORECASE)
_COMMENT_RE = re.compile(r"<!--.*?-->[ \t]*\n?", re.DOTALL)
# A reason link, as blueprints write it: [Why?](#why "...").
WHY_LINK_RE = re.compile(r"\[[^\]\n]*\]\(#why[^\n]*?[\"”]\s*\)")


@dataclass(frozen=True)
class LeadBlueprint:
    """The first language's blueprint and the entries it chose, newest first, with their titles."""

    language: str
    text: str
    refs: tuple[str, ...]
    titles: Mapping[str, str] = field(default_factory=dict)
    skill_ids: frozenset[str] = frozenset()
    sections_offered: frozenset[str] = frozenset()


@dataclass(frozen=True)
class KeptEntry:
    """An entry of the Career Database, with the English title people know it by."""

    entry_id: str
    section: str
    title: str


@dataclass(frozen=True)
class EarlierResume:
    """A saved resume whose entries the next one can keep (see `kept_entries.py`)."""

    saved_at: str
    entries: tuple[KeptEntry, ...]
    # Titles of its entries that were deleted since, and the entries stored since.
    removed: tuple[str, ...] = ()
    added: tuple[KeptEntry, ...] = ()
    # The saved blueprint of each language that shows these entries.
    texts: Mapping[str, str] = field(default_factory=dict)
    # Whether the summaries still say what the Career Database says.
    summary_kept: bool = False


@dataclass
class SharedSelection:
    """
    The choice shared by one run's languages; empty until the first one is written, unless
    the run keeps the entries of an `earlier` resume.
    """

    lead: LeadBlueprint | None = None
    earlier: EarlierResume | None = None
    # The `_id` of each entry chosen, to remember with a saved resume.
    entry_ids: tuple[str, ...] = ()

    def kept_from_earlier(self, language: str) -> Literal["", "all", "entries"]:
        """What this language keeps of an earlier resume: its entries, or its summary too."""
        if self.earlier is None:
            return ""
        return "all" if self.kept_text(language) else "entries"

    def kept_text(self, language: str) -> str:
        """The saved blueprint whose summary this language keeps; empty when a model writes it."""
        kept = self.earlier if self.earlier and self.earlier.summary_kept else None
        return kept.texts.get(language, "") if kept else ""


@dataclass(frozen=True)
class WrittenParts:
    """What the model writes for each language: a summary and the reasons."""

    summary: str
    reasons: Mapping[str, str] = field(default_factory=dict)
    target_matches: frozenset[str] = frozenset()


def with_entry_refs(data: dict[str, Any]) -> dict[str, Any]:
    """A copy of the candidate data whose entries carry a `ref`, the same in every language."""
    labelled = dict(data)
    for section, prefix in _REF_PREFIXES.items():
        entries = data.get(section)
        if isinstance(entries, list):
            labelled[section] = [
                {"ref": f"{prefix}-{position}", **entry} if isinstance(entry, dict) else entry
                for position, entry in enumerate(entries, start=1)
            ]
    return labelled


def entries_by_ref(data: Mapping[str, Any], section: str) -> dict[str, dict[str, Any]]:
    """The labelled entries of a section, by their `ref`."""
    entries = data.get(section)
    return {
        str(entry["ref"]): entry
        for entry in (entries if isinstance(entries, list) else [])
        if isinstance(entry, dict) and "ref" in entry
    }


def strip_selection_marks(blueprint: str) -> str:
    """The blueprint without its selection record or any `ref`, as people read it."""
    text = _COMMENT_RE.sub("", _RECORD_RE.sub("", blueprint))
    return _LOOSE_REF_RE.sub("", text).strip()


def entry_names(section: str, entry: dict[str, Any], language: str) -> list[str]:
    texts = [extract_localized_str(entry.get(key), language) for key in ENTRY_NAMES[section]]
    return [name for name in texts if name]


def _named_entries(
    text: str, section: str, offered: dict[str, dict[str, Any]], language: str
) -> dict[str, int]:
    """The entries whose names all appear in `text`, with the length of those names."""
    text_key = nfkd_key(WHY_LINK_RE.sub("", text))
    found: dict[str, int] = {}
    for ref, entry in offered.items():
        names = [nfkd_key(name) for name in entry_names(section, entry, language)]
        if names and all(name in text_key for name in names):
            found[ref] = sum(map(len, names))
    return found


def _chosen_in_section(
    section: str, offered: dict[str, dict[str, Any]], recorded: list[str], text: str, language: str
) -> list[str]:
    """The recorded entries, plus those with a reason next to their title; else those named."""
    chosen = [ref for ref in recorded if ref in offered]
    for line in text.splitlines():
        named = _named_entries(line, section, offered, language) if "(#why" in line else {}
        if named:
            # A title may hold a shorter one ("Chess" in "Chess Engine"): the line is the longest's.
            chosen.append(max(named, key=named.__getitem__))
    return list(dict.fromkeys(chosen)) or list(_named_entries(text, section, offered, language))


def _skill_key(name: str) -> str:
    return nfkd_key(name.strip(" \t*_`.-•"))


def _hard_skill_names(skills: Any, language: str) -> dict[str, str]:
    """Skill name key to id, for the skills a one-page resume can list."""
    return {
        _skill_key(name): str(skill["_id"])
        for skill in (skills if isinstance(skills, list) else [])
        if isinstance(skill, dict) and "_id" in skill
        if not is_soft_skill_category(skill.get("category"))
        for name in [extract_localized_str(skill.get("name"), language)]
        if name
    }


def listed_skill_ids(text: str, skills: Any, language: str) -> frozenset[str]:
    """Ids of the skills on the lines that are mostly a list of skills."""
    ids_by_name = _hard_skill_names(skills, language)
    chosen: set[str] = set()
    for line in text.splitlines():
        items = re.split(r"[,;|]", re.sub(r"^[^,]*?:", "", line))
        keys = [_skill_key(item) for item in items]
        known = [ids_by_name[key] for key in keys if key in ids_by_name]
        if len(known) * 2 > len(items):
            chosen.update(known)
    return frozenset(chosen)


def read_lead_blueprint(
    raw_blueprint: str, candidate: dict[str, Any], sanitized: dict[str, Any], language: str
) -> LeadBlueprint:
    """
    Read which entries the first blueprint chose, and clean it for display.

    `candidate` is the labelled data the model was given, `sanitized` the full data
    it comes from. `refs` is empty when no choice of projects or experiences is found.
    """
    recorded = [
        ref.lower()
        for match in _RECORD_RE.finditer(raw_blueprint)
        for ref in _REF_RE.findall(match["refs"])
    ]
    text = strip_selection_marks(raw_blueprint)
    dated = with_entry_refs(sanitized)
    refs: list[str] = []
    titles: dict[str, str] = {}
    for section in _REF_PREFIXES:
        offered = entries_by_ref(candidate, section)
        chosen = _chosen_in_section(section, offered, recorded, text, language)
        dates = {ref: entry_sort_date(entry) for ref, entry in entries_by_ref(dated, section).items()}
        refs += sorted(chosen, key=dates.__getitem__, reverse=True)
        titles |= {ref: " | ".join(entry_names(section, offered[ref], language)) for ref in chosen}
    if not any(ref.startswith(("proj-", "exp-")) for ref in refs):
        refs = []
    return LeadBlueprint(
        language=language,
        text=text,
        refs=tuple(refs),
        titles=titles,
        skill_ids=listed_skill_ids(text, sanitized.get("skills"), language),
        sections_offered=frozenset(s for s in _REF_PREFIXES if entries_by_ref(candidate, s)),
    )


def check_written_parts(
    answer: Mapping[str, Any], lead: LeadBlueprint, reference: str
) -> WrittenParts:
    """
    The model's translated parts, without any number the sources never mention.

    `reference` is the profile's own summary in the target language; it stands in
    for a summary that is missing or cannot be trusted.
    """
    sources = f"{lead.text}\n{reference}"

    def _trusted(value: Any) -> str:
        text = " ".join(value.split()) if isinstance(value, str) else ""
        return "" if unsourced_numbers(text, sources) else text

    raw_reasons = answer.get("reasons")
    raw_matches = answer.get("target_matches")
    return WrittenParts(
        summary=_trusted(answer.get("summary")) or reference,
        reasons={
            str(ref): reason
            for ref, value in (raw_reasons.items() if isinstance(raw_reasons, dict) else ())
            if (reason := _trusted(value))
        },
        target_matches=frozenset(
            ref
            for ref in (raw_matches if isinstance(raw_matches, list) else [])
            if isinstance(ref, str)
        ),
    )
