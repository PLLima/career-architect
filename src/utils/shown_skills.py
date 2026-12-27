"""
The skills a one-page resume lists: those the projects and experiences on the page prove.

An entry proves the skills linked to it in the Career Database and those its own
texts name; the page's summary proves those it names. A Master CV shows every
entry, so it lists every skill instead.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping
from typing import Any

from src.utils.latex_formatting import nfkd_key, without_accents
from src.utils.latex_scaffold import extract_localized_str
from src.utils.skill_sorter import is_soft_skill_category

# The sections whose entries link skills.
PROVING_SECTIONS = ("projects", "experiences", "volunteering")
_NOT_PROSE = {"_id", "ref", "metadata", "timeline", "url", "link"}
# "C" or "R" only count alone: not in "C#", "C-level", "R&D" or "C'est".
SHORT_NAME = 2


def _aliases(name: str) -> list[str]:
    """What a skill can be called: "React & Next.js" is named by either of its halves."""
    inside = re.findall(r"\(([^)]*)\)", name)
    parts = re.split(r"\s*[&/]\s*", re.sub(r"\([^)]*\)", "", name))
    return [alias for text in (name, *parts, *inside) if (alias := text.strip())]


def find_name(text: str, name: str) -> Iterator[re.Match[str]]:
    """Every place where a text has a whole name: "Java" is not in "JavaScript"."""
    if len(name) <= SHORT_NAME:
        return re.finditer(rf"(?<![\w+#.&'’-]){re.escape(name)}(?![\w+#&'’-]|\.\w)", text)
    words = r"\s+".join(map(re.escape, without_accents(name).split()))
    whole = rf"(?<![\w+#.]){words}(?![\w+#])"
    return re.finditer(whole, without_accents(text), re.IGNORECASE)


def _names(text: str, alias: str) -> bool:
    return any(find_name(text, alias))


def prose_of(value: Any) -> str:
    """Every text of an entry, without its links, dates and ids."""
    if isinstance(value, Mapping):
        return "\n".join(
            prose_of(item)
            for key, item in value.items()
            if key not in _NOT_PROSE and not str(key).endswith("Url")
        )
    if isinstance(value, list):
        return "\n".join(map(prose_of, value))
    return value if isinstance(value, str) else ""


def linked_skill_ids(entry: Mapping[str, Any]) -> set[str]:
    """The ids of the skills an entry is linked to."""
    refs = entry.get("techStackRefs")
    return {
        str(ref.get("_id") if isinstance(ref, Mapping) else ref)
        for ref in (refs if isinstance(refs, list) else [])
    }


def proven_skill_ids(
    shown_entries: Iterable[Mapping[str, Any]],
    skills: Any,
    asked_for: str = "",
    *,
    summary: str = "",
) -> frozenset[str]:
    """
    Ids of the stored hard skills the shown entries and the page's summary prove,
    plus those the job names.

    Empty when nothing on the page proves one: what the job asks for never stands alone.
    """
    entries = list(shown_entries)
    linked = set().union(*map(linked_skill_ids, entries))
    prose = "\n".join([*map(prose_of, entries), summary])
    proven: set[str] = set()
    asked: set[str] = set()
    for skill in skills if isinstance(skills, list) else []:
        if not isinstance(skill, Mapping) or "_id" not in skill:
            continue
        if is_soft_skill_category(skill.get("category")):
            continue
        skill_id = str(skill["_id"])
        names = prose_of(skill.get("name")).splitlines()
        aliases = [alias for name in names for alias in _aliases(name)]
        if skill_id in linked or any(_names(prose, alias) for alias in aliases):
            proven.add(skill_id)
        elif any(_names(asked_for, alias) for alias in aliases):
            asked.add(skill_id)
    return frozenset(proven | asked) if proven else frozenset()


def keep_skills(skills: Any, skill_ids: frozenset[str]) -> Any:
    """The stored skills with these ids; all of them when no choice was made."""
    if not skill_ids or not isinstance(skills, list):
        return skills
    return [
        skill
        for skill in skills
        if isinstance(skill, Mapping) and str(skill.get("_id")) in skill_ids
    ]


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
    """Ids of the skills on the lines of a plan that are mostly a list of skills."""
    ids_by_name = _hard_skill_names(skills, language)
    chosen: set[str] = set()
    for line in text.splitlines():
        items = re.split(r"[,;|]", re.sub(r"^[^,]*?:", "", line))
        keys = [_skill_key(item) for item in items]
        known = [ids_by_name[key] for key in keys if key in ids_by_name]
        if len(known) * 2 > len(items):
            chosen.update(known)
    return frozenset(chosen)
