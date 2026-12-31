"""
The countries, regions and towns of the world, by the names that people write, in the script of
the country, too. The data is `src/data/places.tsv`, from GeoNames (https://www.geonames.org, CC
BY 4.0), with the names of the countries from the Unicode CLDR (Unicode License v3).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping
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

_LETTERS: Final = str.maketrans({
    "ø": "o", "ł": "l", "ß": "ss", "æ": "ae", "đ": "d", "ı": "i",
    # A keyboard has one apostrophe, and names are written with several: "Côte d’Ivoire".
    **dict.fromkeys("’‘ʼʻ`´", "'"),
})  # fmt: skip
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
    # The three letters of a country by its two.
    three_letters: Mapping[str, str]


def largest_first(places: Iterable[Place]) -> tuple[Place, ...]:
    """
    Every place once, the one with the most people first. Among places of the same size the larger
    kind comes first, so that a text means the same place each time the app runs.
    """
    return tuple(
        sorted(
            set(places),
            key=lambda place: (-place.people, _SIZES[place.kind], place.country, place.region),
        )
    )


def _read_lines() -> Iterator[list[str]]:
    with PLACES_FILE.open(encoding="utf-8") as file:
        for line in file:
            if not line.startswith("#"):
                yield line.rstrip("\n").split("\t")


def _add_countries(
    named: dict[str, list[Place]],
    short: dict[str, list[Place]],
    people_in: dict[tuple[str, str], int],
    abroad: dict[str, list[str]],
) -> None:
    """Every country, by its names here and by those that it has in other languages."""
    for code, names in COUNTRY_NAMES.items():
        whole = sum(people for (its, _), people in people_in.items() if its == code)
        place = Place(code, "", "country", max(1, whole))
        letters, others = abroad.get(code, ["", ""])
        also = (*names, *COUNTRY_ALIASES.get(code, ()))
        for key in (*(place_key(name) for name in also), *others.split("|")):
            named.setdefault(key, []).append(place)
        capitals = (name for name in also if name.isupper() and len(name) < 4)
        for text in filter(None, (code, letters, *capitals)):
            short.setdefault(text, []).append(place)


@lru_cache(maxsize=1)
def _world() -> _World:
    named: dict[str, list[Place]] = {}
    short: dict[str, list[Place]] = {}
    people_in: dict[tuple[str, str], int] = {}
    heads: list[tuple[str, str, list[str]]] = []
    # The short forms of the countries, and their names in other languages.
    abroad: dict[str, list[str]] = {}
    country = region = ""
    for first, name, *more in _read_lines():
        if not first.isdigit():
            if "." not in first:
                abroad[first] = more
                continue
            country, _, region = first.partition(".")
            if region:
                heads.append((country, region, [name, *more]))
            continue
        people, is_province = int(first), name.startswith("=")
        if not is_province:
            people_in[country, region] = people_in.get((country, region), 0) + people
        place = Place(country, region, "province" if is_province else "town", people)
        for key in {nfkd_key(name.lstrip("=")), *more[-1:]}:
            for one in key.translate(_LETTERS).split("|"):
                named.setdefault(one, []).append(place)

    regions: dict[str, dict[str, str]] = {}
    for country, region, (name, abbreviations, others) in heads:
        place = Place(country, region, "region", people_in.get((country, region), 1))
        regions.setdefault(country, {})[region] = name
        for key in {place_key(name), *filter(None, others.translate(_LETTERS).split("|"))}:
            named.setdefault(key, []).append(place)
        for text in filter(None, abbreviations.split("|")):
            short.setdefault(text, []).append(place)

    _add_countries(named, short, people_in, abroad)
    by_size = {
        key: largest_first(places)
        for key, places in named.items()
        if key not in _ORDINARY_WORDS
    }
    return _World(
        named=by_size,
        short={key: largest_first(places) for key, places in short.items()},
        regions={
            code: dict(sorted(names.items(), key=lambda item: place_key(item[1])))
            for code, names in regions.items()
        },
        three_letters={code: more[0] for code, more in abroad.items() if more[0]},
    )


def places_named(text: str) -> tuple[Place, ...]:
    """Every place that a name can mean, the one with the most people first."""
    world = _world()
    name = text.strip(" .")
    short, named = world.short.get(name.replace(".", ""), ()), world.named.get(place_key(name), ())
    if not (short and named):
        return short or named
    return largest_first((*short, *named))


def region_names(country: str) -> list[str]:
    """The regions of a country, by its name, in the order of the alphabet."""
    return list(_world().regions.get(find_country(country) or "", {}).values())


def region_name(country: str, region: str) -> str:
    """What a region is called, by the codes."""
    return _world().regions.get(country, {}).get(region, "")


def region_code(country: str, name: str) -> str:
    """The code of a region of a country with these two letters, by its name; "" without one."""
    regions = _world().regions.get(country, {})
    return next((code for code, its in regions.items() if its == name), "")


def three_letters_of(country: str) -> str:
    """The three letters of a country with these two; "" for one that few employers have."""
    return _world().three_letters.get(country, "")


def name_of_country(code: str) -> str:
    """The English name of a country."""
    return country_name(code)
