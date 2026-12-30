"""
Where a job is, from places as sites write them: "London", "Austin, TX | Remote",
"Amsterdam, Netherlands; Remote - Europe". A place that is not known, or that can be in two
countries, gives nothing, and such a job is never left out because of it.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Final

from src.utils.places import (
    Place,
    name_of_country,
    place_key,
    places_named,
    region_name,
)

# Between two places of a list. The words are also in names, such as "Trinidad and Tobago".
_APART: Final = re.compile(r"\s*[;|/&•·\n]\s*")
_WORDS_APART: Final = re.compile(r"\s(?:or|and|ou|et|e|und|o|y|oder)\s", re.IGNORECASE)
# Between the parts of one place: "Lyon (France)", "USA - Texas - Austin", "US-CA-San Jose".
_WITHIN: Final = re.compile(r"\s*[,()\[\]:]\s*|\s+[-–—]\s+|(?<=\b[A-Z]{2})-(?=[A-Z0-9])")
# "Paris 15e Arrondissement", "75008 Paris", "Lyon (69)"
_NUMBERS: Final = re.compile(
    r"\b(?:cedex )?\d+(?:e|er|[èe]me)?(?: arr(?:ondissement)?\.?)?\b", re.IGNORECASE
)
_NO_PLACE: Final = re.compile(
    r"\b(?:(?:fully |100% )?remote(?:[ -](?:friendly|first|only))?|hybrid|on-?site|in-office"
    r"|offices?|headquarters|hq|t[ée]l[ée]travail|remoto|h[íi]brido|distributed|virtual|greater"
    r"|metropolitan|metro|(?<!bay )area|region|multiple locations|various)\b",
    re.IGNORECASE,
)
# Larger than a country, and written with the name of one.
_WIDE: Final = re.compile(
    r"\b(?:(?:north|south|latin|central)(?:ern)? america|am[ée]rica latina|am[ée]rique"
    r" (?:du nord|du sud|latine)|the americas|central african?|southern africa)\b",
    re.IGNORECASE,
)
_REMOTE: Final = re.compile(
    r"\bremote\b|t[ée]l[ée]travail (?:complet|total)|\bremoto\b", re.IGNORECASE
)
# The only short forms that are a country also when they do not fit what is before them. Others
# are the provinces of Italy, which the data does not have: "Milano (MI)".
_SHORT_COUNTRIES: Final = frozenset({"US", "UK"})
# What a name means that is large in two places, by the codes.
_USUAL: Final = {
    "cambridge": ("GB", "E"),
    "washington": ("US", "DC"),
    "valencia": ("ES", "60"),
    "newcastle": ("GB", "NE"),
    "brest": ("FR", "53"),
    "san jose": ("US", "CA"),
    "santa clara": ("US", "CA"),
    "greenwich": ("US", "CT"),
    "waterloo": ("CA", "08"),
    "salvador": ("BR", "05"),
}
# A name alone means the largest place that has it, if the next one abroad is this much smaller,
# and if it has some people, in thousands: more to look for it among other words.
_CLEARLY: Final = 2.5
_KNOWN_ALONE: Final = 15
_KNOWN_AMONG_WORDS: Final = 100
_MAX_WORDS: Final = 7


@dataclass(frozen=True, order=True)
class Where:
    """A country, and the region in it when that is known, by their English names."""

    country: str
    region: str = ""


@dataclass(frozen=True)
class _Unit:
    """One place in a text, with every meaning that fits its parts."""

    meanings: tuple[Place, ...]
    # Two parts say it together, such as a town and its country.
    is_sure: bool = False


def _together(one: Iterable[Place], other: Sequence[Place]) -> tuple[Place, ...]:
    """The meanings in which one name is in the other: "Paris" and "Texas"."""
    finer = {
        second if first.holds(second) else first
        for first in one
        for second in other
        if first.holds(second) or second.holds(first)
    }
    return tuple(sorted(finer, key=lambda place: (-place.people, place.country, place.region)))


def _among_words(text: str) -> _Unit | None:
    """A place in a longer text: "Seattle WA", "Downtown Toronto", "Paris La Villette"."""
    words = text.split()
    if not 1 < len(words) <= _MAX_WORDS:
        return None
    name, short = " ".join(words[:-1]), words[-1]
    if short.isupper() and (both := _together(places_named(name), places_named(short))):
        return _Unit(both, is_sure=True)
    for count in range(len(words) - 1, 0, -1):
        for part in (words[:count], words[-count:]):
            found = places_named(" ".join(part))
            if found and found[0].people >= _KNOWN_AMONG_WORDS and len(" ".join(part)) > 3:
                return _Unit(found)
    return None


def _units_in(text: str) -> list[_Unit]:
    """The places of one part of a list, in their order."""
    units: list[_Unit] = []
    for raw in _WITHIN.split(text):
        # As it is first: "Région parisienne" and "Greater London" have names of their own.
        part = " ".join(raw.split())
        found = places_named(part)
        if not found:
            part = " ".join(_NUMBERS.sub(" ", _NO_PLACE.sub(" ", part)).split()).strip(" .-–")
            found = places_named(part)
        if not part:
            continue
        unit = _Unit(found) if found else _among_words(part)
        if unit is None:
            continue
        both = _together(units[-1].meanings, unit.meanings) if units else ()
        if both:
            units[-1] = _Unit(both, is_sure=True)
        elif not units or len(part.replace(".", "")) > 2 or part in _SHORT_COUNTRIES:
            units.append(unit)
    return units


def _usual(unit: _Unit, text: str) -> Place | None:
    """What a name alone means for most people."""
    country, region = _USUAL.get(place_key(text), ("", ""))
    return next(
        (one for one in unit.meanings if (one.country, one.region) == (country, region)), None
    )


def _meaning_of(unit: _Unit) -> tuple[str, str] | None:
    """The country and the region that a place means, or nothing when it can be two countries."""
    first, *others = unit.meanings
    if not unit.is_sure and first.kind == "town" and first.people < _KNOWN_ALONE:
        return None
    if first.kind == "country":
        # A country is larger than what else has its name, unless that is Georgia in the USA.
        return first.country, ""
    abroad = [place.people for place in others if place.country != first.country]
    if abroad and first.people < _CLEARLY * max(abroad):
        return None
    elsewhere = [place.people for place in others if place.region not in ("", first.region)]
    is_clear = not elsewhere or first.people >= _CLEARLY * max(elsewhere)
    return first.country, first.region if is_clear else ""


def _listed(text: str) -> list[str]:
    """The places of a list, each with its country or region if it has one."""
    pieces = [
        piece if places_named(piece) else _WORDS_APART.sub(";", piece)
        for piece in _WIDE.sub(" ", text).split(",")
    ]
    return _APART.split(",".join(pieces))


@lru_cache(maxsize=20_000)
def _where(text: str) -> tuple[Where, ...]:
    codes = []
    for part in _listed(text):
        for unit in _units_in(part):
            usual = None if unit.is_sure else _usual(unit, part)
            codes.append((usual.country, usual.region) if usual else _meaning_of(unit))
    return tuple(
        dict.fromkeys(
            Where(name_of_country(country), region_name(country, region))
            for country, region in filter(None, codes)
        )
    )


def where_is(places: Iterable[str]) -> tuple[Where, ...]:
    """The countries and regions of some places; none when no place is known."""
    return tuple(dict.fromkeys(where for place in places for where in _where(place)))


def countries_of(places: Iterable[str]) -> tuple[str, ...]:
    """The countries of some places, by their English names; none when no place is known."""
    return tuple(dict.fromkeys(where.country for where in where_is(places)))


def is_remote(places: Iterable[str], workplace: str = "") -> bool:
    """Whether a job can be done from anywhere, or from a whole country."""
    return any(_REMOTE.search(text) for text in (*places, workplace))
