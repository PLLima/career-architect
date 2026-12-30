"""
The countries, regions and towns of the world, by the names that people write. The data is
`src/data/places.tsv`, from GeoNames (https://www.geonames.org, CC BY 4.0).
"""

from __future__ import annotations

import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Final, Literal

from src.utils.countries import country_name, find_country
from src.utils.country_names import COUNTRY_ALIASES, COUNTRY_NAMES
from src.utils.latex_formatting import nfkd_key

PLACES_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "places.tsv"

# A province or a county is in a region: "Seine-et-Marne", "Kent".
Kind = Literal["country", "region", "province", "town"]

_LETTERS: Final = str.maketrans({"ø": "o", "ł": "l", "ß": "ss", "æ": "ae", "đ": "d", "ı": "i"})
# Regions have such names, and texts mean something else with them.
_ORDINARY_WORDS: Final = frozenset(
    re.findall(
        r"[^|]+",
        "north|south|east|west|central|centre|center|northern|southern|eastern|western|nord|sud|"
        "est|ouest|norte|sul|sur|este|oeste|leste|centro|zuid|noord|oost|ost|sued|mitte|city|"
        "state|coast|west coast|east coast|islands|capital",
    )
)


@lru_cache(maxsize=20_000)
def place_key(name: str) -> str:
    """A name as it is compared: without accents, capitals and letters that few keyboards have."""
    return nfkd_key(name).translate(_LETTERS).strip(" .")


_SIZES: Final[Mapping[Kind, int]] = {"country": 0, "region": 1, "province": 2, "town": 3}


@dataclass(frozen=True, slots=True)
class Place:
    """One meaning of a name: a country, a region or a town."""

    # The two letters of its country.
    country: str
    # The code of its region in that country, or "" when it is not known or a whole country.
    region: str
    kind: Kind
    # In thousands.
    people: int

    def holds(self, other: Place) -> bool:
        """Whether the other place is in this one."""
        if self.country != other.country or _SIZES[self.kind] >= _SIZES[other.kind]:
            return False
        return self.kind == "country" or self.region == other.region != ""


@dataclass(frozen=True)
class _World:
    """Everything the file says."""

    # By the name as it is compared, the one with the most people first.
    named: Mapping[str, tuple[Place, ...]]
    # Short forms such as "TX", which only count in capitals.
    short: Mapping[str, tuple[Place, ...]]
    # The names of the regions of a country by their codes, in the order of the alphabet.
    regions: Mapping[str, Mapping[str, str]]


def _read_lines() -> Iterator[list[str]]:
    with PLACES_FILE.open(encoding="utf-8") as file:
        for line in file:
            if not line.startswith("#"):
                yield line.rstrip("\n").split("\t")


@lru_cache(maxsize=1)
def _world() -> _World:
    named: dict[str, list[Place]] = {}
    short: dict[str, list[Place]] = {}
    people_in: dict[tuple[str, str], int] = {}
    heads: list[tuple[str, str, list[str]]] = []
    country = region = ""
    for first, name, *more in _read_lines():
        if not first.isdigit():
            country, _, region = first.partition(".")
            if region:
                heads.append((country, region, [name, *more]))
            continue
        people, is_province = int(first), name.startswith("=")
        if not is_province:
            people_in[country, region] = people_in.get((country, region), 0) + people
        place = Place(country, region, "province" if is_province else "town", people)
        for key in {nfkd_key(name.lstrip("=")).translate(_LETTERS), *more[-1:]}:
            for one in key.split("|"):
                named.setdefault(one, []).append(place)

    regions: dict[str, dict[str, str]] = {}
    for country, region, (name, abbreviations, others) in heads:
        place = Place(country, region, "region", people_in.get((country, region), 1))
        regions.setdefault(country, {})[region] = name
        for key in {place_key(name), *filter(None, others.split("|"))}:
            named.setdefault(key, []).append(place)
        for text in filter(None, abbreviations.split("|")):
            short.setdefault(text, []).append(place)

    for code, names in COUNTRY_NAMES.items():
        whole = sum(people for (its, _), people in people_in.items() if its == code)
        place = Place(code, "", "country", max(1, whole))
        short.setdefault(code, []).append(place)
        for name in (*names, *COUNTRY_ALIASES.get(code, ())):
            named.setdefault(place_key(name), []).append(place)
            if name.isupper() and len(name) < 4:
                short.setdefault(name, []).append(place)
    by_size = {
        key: tuple(sorted(set(places), key=lambda place: -place.people))
        for key, places in named.items()
        if key not in _ORDINARY_WORDS
    }
    return _World(
        named=by_size,
        short={key: tuple(sorted(set(p), key=lambda one: -one.people)) for key, p in short.items()},
        regions={
            code: dict(sorted(names.items(), key=lambda item: place_key(item[1])))
            for code, names in regions.items()
        },
    )


def places_named(text: str) -> tuple[Place, ...]:
    """Every place that a name can mean, the one with the most people first."""
    world = _world()
    name = text.strip(" .")
    bare = name.replace(".", "")
    return world.short.get(bare, ()) or world.named.get(place_key(name), ())


def region_names(country: str) -> list[str]:
    """The regions of a country, by its name, in the order of the alphabet."""
    return list(_world().regions.get(find_country(country) or "", {}).values())


def region_name(country: str, region: str) -> str:
    """What a region is called, by the codes."""
    return _world().regions.get(country, {}).get(region, "")


def name_of_country(code: str) -> str:
    """The English name of a country."""
    return country_name(code)
