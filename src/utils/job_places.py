"""
Where a job is, from places as sites write them: "London", "Austin, TX | Remote",
"Amsterdam, Netherlands; Remote - Europe". A place that is not known, or that can be in two
countries, gives nothing, and such a job is never left out because of it.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Final

from src.utils.job_terms import is_remote_word
from src.utils.places import (
    Place,
    largest_first,
    name_of_country,
    place_key,
    places_named,
    region_name,
)

# "Le-Plessis-Robinson", which has only one hyphen
_TIED_ARTICLE: Final = re.compile(r"(?<!\w)(L(?:a|e|es))-(?=[A-ZÀ-Ý])")
# Between two places of a list. The words are also in names, such as "Trinidad and Tobago".
_APART: Final = re.compile(r"\s*[;|/&•·\n]\s*")
_WORDS_APART: Final = re.compile(r"\s(?:or|and|ou|et|e|und|o|y|oder)\s", re.IGNORECASE)
# Between the parts of one place: "Lyon (France)", "USA - Texas - Austin", "US-CA-San Jose".
_WITHIN: Final = re.compile(
    r"\s*[,()\[\]:،、，（）]\s*|\s+[-–—]\s+|(?<=\b[A-Z]{2})-\s*(?=[A-Z0-9])"
)
# "Paris 15e Arrondissement", "75008 Paris", "Lyon (69)"
_NUMBERS: Final = re.compile(
    r"\b(?:cedex )?\d+(?:e|er|[èe]me)?(?: arr(?:ondissement)?\.?)?\b", re.IGNORECASE
)
_NO_PLACE: Final = re.compile(
    r"\b(?:(?:fully |100% )?remote(?:[ -](?:friendly|first|only))?|hybrid|on-?site|in-office"
    r"|offices?|hub|headquarters|hq|t[ée]l[ée]travail|remoto|h[íi]brido|distributed|virtual|greater"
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
_SHORT: Final = re.compile(r"[A-Z]{1,2}")
# Behind a small town that nobody knows, these mean the country more often than a part of the
# United States: "Kleindorf, DE". The rest of what can be both says nothing.
_COUNTRY_RATHER: Final = frozenset({"DE"})
_NEVER_SURE: Final = frozenset({"ID", "IL", "IN"})
# A town of this size, in thousands, is meant also when a part of the United States follows that
# does not have it: "Toronto, CA".
_LARGE: Final = 100
# What is a place somewhere, and mostly something else where it stands alone: departments, kinds
# of contracts, parts of the world, and words.
_OTHER_WORDS: Final = frozenset({
    "IT", "HR", "PR", "QA", "PM", "BI", "AI", "ML", "MS", "TV", "EU", "eu", "apac", "emea", "ea",
    "perm", "police", "hub", "male", "mobile", "best", "most", "union", "bar", "split", "of",
    "est", "cst", "mst", "pst", "cet", "gmt", "utc",
})  # fmt: skip
# Many countries have a region of such a name.
_ANY_REGION: Final = re.compile(
    r"(?:(?:north|south|east|west|central|capital|coastal|upper|lower)(?:ern)?[ -]?)+"
    r"(?:region|province|district|state)?",
    re.IGNORECASE,
)
# Writing without spaces between the words.
_NO_SPACES: Final = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")
_LONGEST_NAME: Final = 9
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
    "sf": ("US", "CA"),
    "vitoria": ("BR", "08"),
}
# A name alone means the largest place that has it, if the next one abroad is this much smaller,
# and if it has some people, in thousands: more to look for it among other words.
_CLEARLY: Final = 2.5
_KNOWN_ALONE: Final = 15
_KNOWN_AMONG_WORDS: Final = 100
_MAX_WORDS: Final = 7
_LONGEST_PLACE: Final = 5
_STATE: Final = ("US", "region")


@dataclass(frozen=True, order=True)
class Where:
    """A country, and the region in it when that is known, by their English names."""

    country: str
    region: str = ""


@dataclass(frozen=True)
class _Unit:
    """One place in a text, with every meaning that fits its parts."""

    meanings: tuple[Place, ...]
    # Without what is no part of the name.
    name: str
    # Two parts say it together, such as a town and its country.
    is_sure: bool = False
    # Its name is only a part of what is written: "Bedford" in "Bedford Park".
    is_part: bool = False


def _together(one: Iterable[Place], other: Sequence[Place]) -> tuple[Place, ...]:
    """The meanings in which one name is in the other: "Paris" and "Texas"."""
    finer = {
        second if first.holds(second) else first
        for first in one
        for second in other
        if first.holds(second) or second.holds(first)
    }
    return largest_first(finer)


def _among_words(text: str) -> _Unit | None:
    """A place in a longer text: "Seattle WA", "Downtown Toronto", "Paris La Villette"."""
    words = text.split()
    if not 1 < len(words) <= _MAX_WORDS:
        return None
    name, short = " ".join(words[:-1]), words[-1]
    if short.isupper() and (both := _together(places_named(name), places_named(short))):
        return _Unit(both, name, is_sure=True)
    for count in range(len(words) - 1, 0, -1):
        for part in (" ".join(words[:count]), " ".join(words[-count:])):
            found = places_named(part)
            is_name = len(part) > 3 or not part.isascii()
            if found and is_name and found[0].people >= _KNOWN_AMONG_WORDS:
                return _Unit(found, part, is_part=True)
    return None


def _without_spaces(text: str) -> _Unit | None:
    """The places with which a text begins that has no spaces: "東京都港区六本木6-10-1"."""
    unit: _Unit | None = None
    while text and _NO_SPACES.search(text):
        ends = range(min(len(text), _LONGEST_NAME), 1, -1)
        end = next((end for end in ends if places_named(text[:end])), 0)
        found = places_named(text[:end]) if end else ()
        finer = _together(unit.meanings, found) if unit else found
        if not finer:
            break
        unit = _Unit(finer, text[:end], is_sure=unit is not None)
        text = text[end:].lstrip(" ·・")
    return unit


def _state(unit: _Unit, following: _Unit | None) -> _Unit | None:
    """
    The part of the United States that two letters mean behind a town that is not known. When a
    country follows, it says whether they mean one: "Salamanca, CO, Chile".
    """
    state = tuple(place for place in unit.meanings if (place.country, place.kind) == _STATE)
    if following is None:
        is_state = unit.name not in _COUNTRY_RATHER | _NEVER_SURE
    else:
        is_state = any(place.country == _STATE[0] for place in following.meanings)
    return _Unit(state, unit.name, is_sure=True) if state and is_state else None


def _unit_of(raw: str) -> _Unit | None:
    """The place that one part of a text names, or `None`. Its name is empty for no name at all."""
    # As it is first: "Région parisienne" and "Greater London" have names of their own.
    part = " ".join(raw.split())
    found = places_named(part)
    if not found:
        part = " ".join(_NUMBERS.sub(" ", _NO_PLACE.sub(" ", part)).split()).strip(" .-–")
        found = places_named(part)
    if not found and "-" in part:
        # As addresses of pages write it: "new-zealand", "cote-d-ivoire".
        spaced = re.sub(r"\b([dl]) (?=\w)", r"\1'", part.replace("-", " "))
        found = places_named(part.replace("-", " ")) or places_named(spaced)
    if found or not part:
        return _Unit(found, part)
    return _without_spaces(part) if _NO_SPACES.search(part) else _among_words(part)


def _with_short(
    units: list[_Unit], short: _Unit, following: _Unit | None, *, is_town_unknown: bool
) -> None:
    """
    Two letters that do not fit what is before them. "Cuba, MO" is a town that has the name of a
    country, "Newport, CA" is not the one in Wales, and "Milano (MI)" is a province of Italy.
    """
    before = units[-1].meanings[0] if units else None
    if before is None:
        if len(short.name) < 2:
            # "N/A"
            return
        if not is_town_unknown:
            units.append(short)
        elif state := _state(short, following):
            units.append(state)
        elif following and following.meanings[0].kind == "country":
            # "Kempton Park, GP, South Africa": the country says it, and the letters if they fit.
            if _together(following.meanings, short.meanings):
                units.append(short)
        elif short.name not in _NEVER_SURE:
            units.append(short)
        return
    is_known = before.kind == "town" and before.people >= _LARGE and not units[-1].is_part
    # "California - LA"
    is_state_already = (before.country, before.kind) == _STATE
    if before.country == "IT" or is_known or is_state_already:
        return
    if state := _state(short, following):
        units[-1] = state


def _is_elsewhere(town: _Unit, state: _Unit) -> bool:
    """
    Whether a small town has the name of one in another country: "Marblehead, Ohio". Only North
    America has so many of them.
    """
    first, last = town.meanings[0], state.meanings[0]
    if town.is_sure or first.kind in {"country", "region"}:
        return False
    # "San Francisco Bay Area, New York" are two places.
    is_town_too = any(place.kind == "town" and place.people >= _LARGE for place in state.meanings)
    is_known = is_town_too if town.is_part else first.people >= _LARGE
    return last.kind == "region" and last.country in {"US", "CA"} and not is_known


def _units_in(text: str) -> list[_Unit]:
    """The places of one part of a list, in their order."""
    units: list[_Unit] = []
    is_town_unknown = False
    named = [_unit_of(raw) for raw in _WITHIN.split(text)]
    for number, unit in enumerate(named):
        if unit is None:
            is_town_unknown = is_town_unknown or not units
            continue
        if not unit.meanings:
            continue
        both = _together(units[-1].meanings, unit.meanings) if units else ()
        name = unit.name.replace(".", "")
        if both:
            units[-1] = _Unit(both, units[-1].name, is_sure=True)
        elif name in _SHORT_COUNTRIES or not _SHORT.fullmatch(name):
            if units and _is_elsewhere(units[-1], unit):
                units.pop()
            units.append(unit)
        else:
            later = named[number + 1:]
            following = next((one for one in later if one and one.meanings), None)
            _with_short(units, unit, following, is_town_unknown=is_town_unknown)
    return units


def _usual(unit: _Unit, text: str) -> Place | None:
    """What a name alone means for most people: "Washington", but not "Republic, Washington"."""
    alone = place_key(" ".join(_NO_PLACE.sub(" ", text).split()))
    country, region = _USUAL.get(alone, ("", ""))
    return next(
        (one for one in unit.meanings if (one.country, one.region) == (country, region)), None
    )


def _meaning_of(unit: _Unit) -> tuple[str, str] | None:
    """The country and the region that a place means, or nothing when it can be two countries."""
    first, *others = unit.meanings
    if not unit.is_sure:
        if first.kind == "town" and first.people < _KNOWN_ALONE:
            return None
        if unit.name in _OTHER_WORDS or place_key(unit.name) in _OTHER_WORDS:
            return None
        if first.kind == "region" and _ANY_REGION.fullmatch(unit.name):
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
    for part in _listed(_TIED_ARTICLE.sub(r"\1 ", text)):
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


def names_only_places(words: Sequence[str], also: Collection[str] = ()) -> bool:
    """Whether words are nothing but places, and some others: "Loire et Haute-Loire"."""
    if not words:
        return True
    if words[0] in also and names_only_places(words[1:], also):
        return True
    return any(
        places_named(" ".join(words[:count])) and names_only_places(words[count:], also)
        for count in range(min(len(words), _LONGEST_PLACE), 0, -1)
    )


def countries_of(places: Iterable[str]) -> tuple[str, ...]:
    """The countries of some places, by their English names; none when no place is known."""
    return tuple(dict.fromkeys(where.country for where in where_is(places)))


def is_remote(places: Iterable[str], workplace: str = "") -> bool:
    """Whether a job can be done from anywhere, or from a whole country."""
    return any(_REMOTE.search(text) or is_remote_word(text) for text in (*places, workplace))
