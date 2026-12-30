"""
Writes `src/data/places.tsv`, the regions and towns of every country that the Job Digest knows,
from the open data of GeoNames (https://www.geonames.org, CC BY 4.0).

    python -m scripts.build_places FOLDER

FOLDER holds `admin1CodesASCII.txt`, `admin2Codes.txt`, `cities5000.txt` and
`alternateNamesV2.txt` from https://download.geonames.org/export/dump/.
"""

from __future__ import annotations

import csv
import sys
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping
from pathlib import Path
from typing import Final

from src.utils.country_names import COUNTRY_NAMES
from src.utils.places import PLACES_FILE, place_key
from src.utils.safe_files import write_file

_HEADER: Final = """\
# Regions and towns of the world, for the Job Digest. Written by scripts/build_places.py.
# Source: GeoNames (https://www.geonames.org), CC BY 4.0. Changed: selected, shortened, and the
# towns of England put in its nine regions, and regions redrawn that have changed since.
# A region: "COUNTRY.CODE", name, short forms, other names. What is in it comes after it, with the
# people in thousands, the name and other names; "=" is before a province or county, and the rest
# are towns. The code of a region that is not known is empty.
"""
# Languages in which postings name a town of another country.
_LANGUAGES: Final = frozenset({"en", "fr", "pt", "es", "de", "it", "nl"})
# The languages of a country that are not among them.
_OWN: Final[Mapping[str, str]] = {
    "SE": "sv", "DK": "da", "NO": "no", "FI": "fi", "PL": "pl", "CZ": "cs", "TR": "tr",
    "RO": "ro", "HU": "hu", "AD": "ca",
}  # fmt: skip
# Countries where people name the province or county more often than the region.
_WITH_PROVINCES: Final = frozenset({"FR", "IT", "ES", "BE", "GB", "IE"})
# The nine regions of England, which is one region for GeoNames, by the codes of their counties.
_ENGLAND: Final[Mapping[str, tuple[str, str]]] = {
    "LND": ("London", "GLA"),
    "SE": ("South East England", "B3 B6 B9 E2 F2 G2 G5 I3 I6 K2 K6 K7 M1 M4 N7 P4 P6 P9 Q2"),
    "SW": ("South West England", "A4 AA B7 C6 D4 D6 E6 J4 K4 M3 M6 N9 O4 P8 Z9"),
    "E": ("East of England", "C3 E4 F8 I1 I9 K3 M5 N5 O3 Z5 Z6"),
    "EM": ("East Midlands", "D2 D3 H4 H5 H7 J8 J9 L4 NNH WNH"),
    "WM": ("West Midlands", "A7 C7 D7 F7 L6 L7 M2 M9 N4 O2 O8 P3 Q3 Q4"),
    "NW": ("North West England",
           "A8 A9 B1 C1 C9 E9 G9 H2 H8 I2 K1 L2 L5 L8 N1 N2 O1 O6 P2 P7 Q1 Z7 Z8"),
    "NE": ("North East England", "D1 D8 E5 F5 I5 I7 J5 J6 K9 M7 N3 N6"),
    "YH": ("Yorkshire and the Humber", "A3 B4 C2 D5 E1 G6 G8 H3 J2 J3 J7 L3 L9 O7 Q5"),
}  # fmt: skip
_ENGLISH_REGION: Final = {
    county: code for code, (_, counties) in _ENGLAND.items() for county in counties.split()
}
# Regions that have changed since, by their new code: the name, other names, and the regions or
# provinces of the data that are in them now. The names of a whole region go on naming the new one.
_REDRAWN: Final[Mapping[str, tuple[str, str, str]]] = {
    # Two regions became one on January 1, 2027 (law 699 of 2025).
    "DK.E": (
        "Eastern Denmark", "region ostdanmark|ostdanmark|region of eastern denmark",
        "DK.17 DK.20",
    ),
    # A province and a city became one on July 1, 2026.
    "KR.JG": (
        "Jeonnam-Gwangju", "gwangju special city|jeonnam-gwangju integrated special city",
        "KR.16 KR.18",
    ),
    # Made of provinces of two other regions in June 2024 (Republic Act 12000).
    "PH.18": ("Negros Island Region", "nir|negros|negros island", "PH.06.H3 PH.07.46 PH.07.69"),
}  # fmt: skip
_NEW_REGION: Final = {
    part: code.partition(".")[2]
    for code, (_, _, parts) in _REDRAWN.items()
    for part in parts.split()
}
# How a region is called in the app, where the name in the data is not the usual one.
_NAMES: Final[Mapping[str, str]] = {
    "DE.16": "Berlin", "DE.08": "Rhineland-Palatinate", "FR.75": "Nouvelle-Aquitaine",
    "BR.07": "Distrito Federal", "DE.01": "Baden-Württemberg", "VN.48": "Da Nang",
    "VN.79": "Ho Chi Minh City", "VN.92": "Can Tho",
}  # fmt: skip
# Short names and areas that people write, and that the data does not have.
_ALSO: Final[Mapping[str, str]] = {
    "FR.11": "idf|region parisienne|paris region|greater paris|paris area|grand paris",
    "US.NY New York City": "nyc|manhattan|new york metropolitan",
    "US.CA San Francisco": "sf|san francisco bay|bay area|sf bay|silicon valley",
    "US.DC Washington": "washington dc|washington d.c.",
    "US.CA Los Angeles": "greater los angeles",
    "BR.27 São Paulo": "grande sao paulo|sampa",
    "MX.09 Mexico City": "cdmx|ciudad de mexico|df",
    "GB.LND London": "city of london|greater london|central london|canary wharf",
    "IN.16 Mumbai": "bombay|navi mumbai",
    "IN.10 Gurugram": "gurgaon",
    "IN.19 Bengaluru": "bangalore",
    "VN.79 Ho Chi Minh City": "hcmc|saigon",
    "IL.05 Tel Aviv": "tel aviv-yafo|tel aviv-jaffa",
    "PL.77 Kraków": "cracow|krakow",
    "RS.SE Belgrade": "beograd",
    "FR.11 Vélizy-Villacoublay": "velizy",
    "US.MA Boston": "greater boston",
    "US.IL Chicago": "greater chicago|chicagoland",
    "CA.08 Toronto": "gta|greater toronto",
    # The regions of France until 2016, which postings still name.
    "FR.27": "bourgogne|burgundy|franche-comte",
    "FR.28": "basse-normandie|haute-normandie",
    "FR.32": "nord-pas-de-calais|picardie|picardy",
    "FR.44": "alsace|lorraine|champagne-ardenne",
    "FR.75": "aquitaine|limousin|poitou-charentes",
    "FR.76": "midi-pyrenees|languedoc-roussillon",
    "FR.84": "rhone-alpes|auvergne",
    # The provinces of Vietnam until July 2025.
    "VN.08": "ha giang",
    "VN.15": "yen bai",
    "VN.19": "bac kan",
    "VN.25": "vinh phuc|hoa binh",
    "VN.24": "bac giang",
    "VN.33": "hung yen|thai binh",
    "VN.31": "hai duong",
    "VN.37": "ha nam|nam dinh",
    "VN.44": "quang binh",
    "VN.48": "quang nam",
    "VN.51": "kon tum",
    "VN.52": "binh dinh",
    "VN.56": "ninh thuan",
    "VN.68": "dak nong|binh thuan",
    "VN.66": "phu yen",
    "VN.79": "binh duong|ba ria-vung tau|hcmc",
    "VN.75": "binh phuoc",
    "VN.80": "long an",
    "VN.92": "soc trang|hau giang",
    "VN.86": "ben tre|tra vinh",
    "VN.82": "tien giang",
    "VN.96": "bac lieu",
    "VN.91": "kien giang",
}
# Places of work that are no town, with the region they are in.
_MORE_TOWNS: Final = (
    ("FR", "11", "La Défense", "paris la defense"),
    ("FR", "11", "Saclay", "paris-saclay|plateau de saclay"),
    ("FR", "93", "Sophia Antipolis", ""),
    ("US", "TX", "Starbase", ""),
)
# People that such a place counts for, in thousands.
_PLACE_OF_WORK: Final = 50
_SMALLEST_WITH_NAMES: Final = 15_000


def _rows(path: Path) -> Iterator[list[str]]:
    with path.open(encoding="utf-8", newline="") as file:
        yield from csv.reader(file, delimiter="\t", quoting=csv.QUOTE_NONE)


def _is_latin(name: str) -> bool:
    return all(char < "\u0250" or not char.isalpha() for char in place_key(name))


def _region_of(country: str, region: str, county: str) -> str:
    """The region of a town today; one in England is in one of the nine."""
    if (country, region) == ("GB", "ENG"):
        return _ENGLISH_REGION.get(county, "")
    whole = f"{country}.{region}"
    return _NEW_REGION.get(f"{whole}.{county}") or _NEW_REGION.get(whole, region)


class _Names:
    """The other names of the places, by their number in GeoNames."""

    def __init__(self, path: Path, countries: Mapping[str, str]) -> None:
        self.short: dict[str, list[str]] = defaultdict(list)
        self.other: dict[str, list[str]] = defaultdict(list)
        for _, place, language, name, _, _, slang, old, *_ in _rows(path):
            country = countries.get(place)
            if country is None or slang or old or not _is_latin(name):
                continue
            if language == "abbr":
                self.short[place].append(name)
            elif language in _LANGUAGES or language == _OWN.get(country):
                self.other[place].append(name)


def _joined(names: Iterable[str], taken: Iterable[str]) -> str:
    """Names that say something new, as they are compared."""
    known = {place_key(name) for name in taken}
    found = dict.fromkeys(place_key(name) for name in names if name)
    return "|".join(name for name in found if name not in known and "|" not in name)


def build(folder: Path) -> str:
    """The whole file."""
    regions = {row[0]: (row[1], row[3]) for row in _rows(folder / "admin1CodesASCII.txt")}
    provinces = [
        row for row in _rows(folder / "admin2Codes.txt") if row[0][:2] in _WITH_PROVINCES
    ]
    towns = [row for row in _rows(folder / "cities5000.txt") if row[8] in COUNTRY_NAMES]
    countries = {
        **{number: code[:2] for code, (_, number) in regions.items()},
        **{row[3]: row[0][:2] for row in provinces},
        **{row[0]: row[8] for row in towns},
    }
    names = _Names(folder / "alternateNamesV2.txt", countries)

    lines: dict[str, list[tuple[int, str]]] = {}
    heads: dict[str, str] = {}
    former: dict[str, list[str]] = defaultdict(list)
    for code, (name, number) in regions.items():
        if code[:2] not in COUNTRY_NAMES or code == "GB.ENG":
            continue
        if code in _NEW_REGION:
            former[f"{code[:2]}.{_NEW_REGION[code]}"] += [name, *names.other[number]]
            continue
        shown = _NAMES.get(code, name)
        own = code.partition(".")[2]
        short = [*names.short[number], *([own] if own.isalpha() else [])]
        known = [text for text in short if text.isupper() and text.isalpha() and len(text) < 4]
        others = [name, *names.other[number], *_ALSO.get(code, "").split("|")]
        heads[code] = f"{shown}\t{'|'.join(dict.fromkeys(known))}\t{_joined(others, [shown])}"
    for own, (shown, _) in _ENGLAND.items():
        heads[f"GB.{own}"] = f"{shown}\t\t"
    for code, (shown, new_names, _) in _REDRAWN.items():
        known_as = [*new_names.split("|"), *former[code]]
        heads[code] = f"{shown}\t\t{_joined(known_as, [shown])}"

    people_in: dict[str, int] = defaultdict(int)
    for row in towns:
        number, name, plain, country, people = row[0], row[1], row[2], row[8], int(row[14] or 0)
        code = f"{country}.{_region_of(country, row[10], row[11])}"
        if code not in heads:
            code = f"{country}."
            heads.setdefault(code, "\t\t")
        people_in[f"{country}.{row[10]}.{row[11]}"] += people
        others = names.other[number] if people >= _SMALLEST_WITH_NAMES else []
        also = _joined([plain, *others, *_ALSO.get(f"{code} {name}", "").split("|")], [name])
        lines.setdefault(code, []).append((max(1, round(people / 1000)), f"{name}\t{also}"))
    for code, name, plain, number in provinces:
        country, region, county = code.split(".", 2)
        also = _joined([plain, *names.other[number]], [name])
        lines.setdefault(f"{country}.{_region_of(country, region, county)}", []).append(
            (max(1, round(people_in[code] / 1000)), f"={name}\t{also}")
        )
    for country, region, name, also in _MORE_TOWNS:
        lines[f"{country}.{region}"].append((_PLACE_OF_WORK, f"{name}\t{also}"))

    written = [_HEADER.rstrip("\n")]
    for code in sorted(heads):
        written.append(f"{code}\t{heads[code]}")
        written += [
            f"{people}\t{rest}".rstrip("\t")
            for people, rest in sorted(lines.get(code, []), key=lambda town: (-town[0], town[1]))
        ]
    return "\n".join(written) + "\n"


def main(arguments: list[str]) -> int:
    """Write the file from the folder that is named."""
    write_file(PLACES_FILE, build(Path(arguments[0])).encode())
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main(sys.argv[1:]))
