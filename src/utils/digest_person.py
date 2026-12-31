"""
What the Career Database says about the jobs that somebody looks for: the fields of their focus
areas, internships while they study, and what can rule a job out. Nothing of it leaves the
computer: the lists of all jobs are read, and compared here.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Iterable, Iterator, Mapping
from dataclasses import dataclass, field
from typing import Any, Final, Literal

from src.utils.job_fields import FIELDS, fields_of_focus
from src.utils.job_levels import ChosenLevel, levels_since
from src.utils.job_text import spoken_language
from src.utils.job_tools import tool_skills
from src.utils.job_wishes import Wanted
from src.utils.latex_formatting import nfkd_key
from src.utils.match_career import Career, read_career

# Fields that are looked for, too, by whoever has one of these among their focus areas, because
# much of the work is alike. User Settings will ask for it one day, and this is the only place
# that says it until then.
_ALSO_FIELDS: Final[Mapping[str, frozenset[str]]] = {
    "quant": frozenset({"software", "data", "machine_learning", "science"}),
}

FieldOrigin = Literal["focus_area", "extra"]


@dataclass(frozen=True)
class FieldChoice:
    """A field that can be looked for."""

    key: str
    name: str
    origin: FieldOrigin
    # What the titles of its jobs say, for a focus area that the app knows no field for.
    words: tuple[str, ...] = ()


@dataclass(frozen=True)
class Person:  # pylint: disable=too-many-instance-attributes
    """What the Career Database says about somebody, as far as jobs are compared with it."""

    choices: tuple[FieldChoice, ...]
    default_fields: tuple[str, ...]
    default_levels: tuple[ChosenLevel, ...]
    # The languages that they speak well, by their English names.
    spoken: frozenset[str]
    has_doctorate: bool
    # The skills that are tools or methods.
    skills: tuple[str, ...]
    career: Career
    # The fields that the app knows for a focus area by now. Settings can still name the area
    # itself, from a version that knew none for it.
    fields_of_area: Mapping[str, tuple[str, ...]] = field(default_factory=dict)

    def fields_now(self, keys: Iterable[str]) -> list[str]:
        """The chosen fields that are there, in the form that this version has for them."""
        there = {choice.key for choice in self.choices}
        named = (now for key in keys for now in self.fields_of_area.get(key, (key,)))
        return [key for key in dict.fromkeys(named) if key in there]

    def wanted(
        self, fields: Collection[str], levels: Collection[ChosenLevel], **others: Any
    ) -> Wanted:
        """What they look for, with these fields and levels, and what else matters to them."""
        chosen = [choice for choice in self.choices if choice.key in fields]
        return Wanted(
            fields=frozenset(choice.key for choice in chosen if not choice.words),
            levels=frozenset(levels),
            own_fields=tuple((choice.name, choice.words) for choice in chosen if choice.words),
            **others,
        )


def _entries(profile: Mapping[str, Any], section: str) -> Iterator[Mapping[str, Any]]:
    held = profile.get(section)
    yield from (e for e in (held if isinstance(held, list) else []) if isinstance(e, Mapping))


def _part(entry: Mapping[str, Any], name: str) -> Mapping[str, Any]:
    held = entry.get(name)
    return held if isinstance(held, Mapping) else {}


def _texts(value: Any) -> list[str]:
    """A text in every language in which it is there, English first."""
    texts = value if isinstance(value, Mapping) else {"en": value}
    named = sorted(texts.items(), key=lambda item: str(item[0]) != "en")
    return [text.strip() for _, text in named if isinstance(text, str) and text.strip()]


def _phrases(names: Iterable[str]) -> tuple[str, ...]:
    """What a title can say for a focus area: "Space Systems & Avionics" is two of them."""
    parts = (
        part.strip() for name in names for part in re.split(r"\s+(?:&|and|et|e)\s+|[/,]", name)
    )
    return tuple(dict.fromkeys(part for part in parts if len(part) > 2))


def _focus_choices(
    profile: Mapping[str, Any],
) -> tuple[list[FieldChoice], dict[str, tuple[str, ...]]]:
    """The fields that the active focus areas mean, and those of each area that has some."""
    choices: dict[str, FieldChoice] = {}
    known_of: dict[str, tuple[str, ...]] = {}
    for number, area in enumerate(_entries(profile, "focusAreas")):
        names = _texts(area.get("title"))
        if not names or _part(area, "metadata").get("isActive") is False:
            continue
        own_key = f"focus-{area.get('_id') or number}"
        known = fields_of_focus(names, " ".join(_texts(area.get("description"))[:1]))
        for key in known:
            choices.setdefault(key, FieldChoice(key, FIELDS[key].name, "focus_area"))
        if known:
            known_of[own_key] = known
        elif words := _phrases(names):
            choices[own_key] = FieldChoice(own_key, names[0], "focus_area", words)
    return list(choices.values()), known_of


def _is_studying(profile: Mapping[str, Any], month: str) -> bool:
    """Whether a degree goes on in a month, such as 2026-12."""
    for entry in _entries(profile, "education"):
        about, dates = _part(entry, "metadata"), _part(entry, "timeline")
        end = str(dates.get("endDate") or "")
        is_degree = about.get("type") in {"degree", "", None}
        has_begun = str(dates.get("startDate") or "") <= month
        goes_on = end >= month if end else about.get("ongoing") is not False
        if is_degree and has_begun and goes_on:
            return True
    return False


_DOCTORATE = re.compile(r"\bph\.? ?d\b|\bdoctora(?:te|l|t)\b|\bdoutorado\b|\bdoctor of\b")


def _has_doctorate(profile: Mapping[str, Any]) -> bool:
    """Whether they have a doctorate, or work on one."""
    names = (
        nfkd_key(name) for e in _entries(profile, "education") for name in _texts(e.get("degree"))
    )
    return any(_DOCTORATE.search(name) for name in names)


_FRAMEWORK_LEVEL = re.compile(r"\b([abc][12])\b")
_NOT_WELL = re.compile(
    r"\b(?:basic|beginner|elementary|intermediate|notions?|limited|debutant|elementaire|"
    r"intermediaire|scolaire|basico|iniciante|elementar|intermediario)\b"
)


def _is_spoken_well(level: Any) -> bool:
    """Whether a level is enough for a job that asks to speak a language well: B2, or more."""
    said = nfkd_key(" ".join(_texts(level)))
    if named := _FRAMEWORK_LEVEL.search(said):
        return named[1] >= "b2"
    return not _NOT_WELL.search(said)


def _spoken(profile: Mapping[str, Any]) -> frozenset[str]:
    names = (
        spoken_language(name)
        for entry in _entries(profile, "languages")
        if _is_spoken_well(entry.get("level"))
        for name in _texts(entry.get("language"))
    )
    return frozenset(filter(None, names))


def read_person(profile: Mapping[str, Any], month: str) -> Person:
    """What a profile says about the jobs that fit, in a month such as 2026-12."""
    focus, fields_of_area = _focus_choices(profile)
    in_focus = {choice.key: choice for choice in focus}
    known = [in_focus.get(key, FieldChoice(key, one.name, "extra")) for key, one in FIELDS.items()]
    own = [choice for choice in focus if choice.words]
    also = [
        key for key, near in _ALSO_FIELDS.items() if key not in in_focus and near & in_focus.keys()
    ]
    return Person(
        choices=(*known, *own),
        # None without an active focus area: nobody knows then what they look for.
        default_fields=(*in_focus, *also),
        default_levels=(
            ("internship",) if _is_studying(profile, month) else tuple(levels_since(["regular"]))
        ),
        spoken=_spoken(profile),
        has_doctorate=_has_doctorate(profile),
        skills=tool_skills(profile),
        career=read_career(profile),
        fields_of_area=fields_of_area,
    )
