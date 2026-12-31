"""
Asks EURES for jobs: the site on which the public employment services of 31 countries of Europe
put their open jobs, for every kind of work. It is by far the largest list that the app reads,
and it needs no words: it knows the profession and the region of each job by codes
(`src/data/eures_codes.toml`), whatever language the job is written in.

https://europa.eu/eures. The jobs may be used when the European Labour Authority is named as
their source.
"""

from __future__ import annotations

import datetime
import json
import tomllib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from functools import lru_cache
from itertools import product
from pathlib import Path
from typing import Any, Final

from src.utils.job_boards import Ask, Asked, data_in
from src.utils.job_levels import ChosenLevel
from src.utils.local_time import local_now
from src.utils.narrowed_lists import MOST_JOBS, Sought, english_name, number_in
from src.utils.open_jobs import OpenJob, day_of, entries_in, part_of, said
from src.utils.page_values import prose_of
from src.utils.places import region_name
from src.utils.search_words import FALLBACK_LANGUAGE, LEVELS_WITH_WORDS, search_words
from src.utils.site_answers import Answer

CODES_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "eures_codes.toml"
_SEARCH: Final = "https://europa.eu/eures/api/jv-searchengine/public/jv-search/search"
_PAGE: Final = "https://europa.eu/eures/portal/jv-se/jv-details/{}?lang=en"
_PROFESSION: Final = "http://data.europa.eu/esco/isco/C{}"
# The site gives no more at once.
_PER: Final = 50
# One question for each country and field, as long as there are not more of them.
_MOST_SEARCHES: Final = MOST_JOBS // _PER
# The languages of the jobs in each country, which is also the list of the countries.
_LANGUAGES: Final[Mapping[str, tuple[str, ...]]] = {
    "AT": ("de",), "BE": ("fr", "nl"), "BG": ("bg",), "CH": ("de", "fr", "it"), "CY": ("el",),
    "CZ": ("cs",), "DE": ("de",), "DK": ("da",), "EE": (), "ES": ("es",), "FI": ("fi",),
    "FR": ("fr",), "GR": ("el",), "HR": ("hr",), "HU": ("hu",), "IE": (), "IS": (), "IT": ("it",),
    "LI": ("de",), "LT": (), "LU": ("fr", "de"), "LV": (), "MT": (), "NL": ("nl",),
    "NO": ("nb",), "PL": ("pl",), "PT": ("pt",), "RO": ("ro",), "SE": ("sv",), "SI": (),
    "SK": ("sk",),
}  # fmt: skip
EURES_COUNTRIES: Final = tuple(_LANGUAGES)
# How much of the code of a region the site finds jobs by, which no list of it says: whole states
# of Germany and Belgium, larger regions elsewhere, and the smallest ones in three countries. In
# countries without a number here, it finds none by a region.
_FOUND_BY: Final[Mapping[str, int]] = {
    "AT": 4, "BE": 3, "BG": 4, "CH": 4, "CZ": 5, "DE": 3, "DK": 4, "ES": 4, "FI": 5, "FR": 4,
    "GR": 4, "IT": 4, "NL": 4, "NO": 4, "PL": 4, "RO": 4, "SE": 5, "SK": 4,
}  # fmt: skip
# The site calls Greece by the letters of its Greek name.
_CODES: Final = {"GR": "el"}
# The kind of job that the services have a code for. They hardly use those for the other kinds.
_KNOWN_KINDS: Final[tuple[ChosenLevel, ...]] = ("apprenticeship",)
# What the site says about a job in codes, for people. "directhire" and "contract" are said of
# nearly every job.
_KINDS: Final = {
    "apprenticeship": "Apprenticeship",
    "internship": "Internship",
    "oncall": "On call",
    "seasonal": "Seasonal",
    "selfemployed": "Self-employed",
    "temporary": "Temporary",
    "volunteer": "Volunteering",
    "fulltime": "Full time",
    "parttime": "Part time",
}


@lru_cache(maxsize=1)
def _codes() -> Mapping[str, Any]:
    return tomllib.loads(CODES_FILE.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _regions_by_code() -> Mapping[str, tuple[str, str]]:
    """The country and the region for each code of the site."""
    return {
        code: (country, region)
        for country, regions in _codes()["regions"].items()
        for region, codes in regions.items()
        for code in codes.split()
    }


# Some services leave a job on the site for years.
_LONGEST_OPEN: Final = datetime.timedelta(days=180)
# Several letters or keys that one question is about.
type _Keys = tuple[str, ...]


@dataclass(frozen=True)
class _Search:
    """One question, without the number of its part."""

    countries: _Keys = ()
    # Those that the site knows by their professions, or else one that is searched by its name.
    fields: _Keys = ()
    kinds: tuple[ChosenLevel, ...] = ()


def _places(search: _Search, sought: Sought) -> list[str]:
    """The codes of the countries, or of the regions of them that somebody looks for."""
    codes: list[str] = []
    for country in search.countries:
        known: Mapping[str, str] = _codes()["regions"].get(country, {})
        regions = [known.get(region, "") for its, region in sought.regions if its == country]
        length = _FOUND_BY.get(country, 0)
        wanted = [code for region in regions for code in region.split() or [""]]
        if length and wanted and all(len(code) >= length for code in wanted):
            codes += (code[:length] for code in wanted)
        else:
            codes.append(_CODES.get(country, country.lower()))
    return list(dict.fromkeys(codes))


def _words(search: _Search) -> list[str]:
    """
    What the title of a job has to say. The site finds a job with any word of a text, and only
    those that have one of each text.
    """
    languages = [language for code in search.countries for language in _LANGUAGES[code]]
    texts: list[str] = []
    if search.kinds and search.kinds != _KNOWN_KINDS:
        every = dict.fromkeys([*languages, FALLBACK_LANGUAGE])
        words = (w for kind in search.kinds for one in every for w in search_words(kind, one))
        # Of two words that belong together, each alone would find something else.
        texts.append(" ".join(dict.fromkeys(word for word in words if " " not in word)))
    if search.fields and search.fields[0] not in _codes()["fields"]:
        language = languages[0] if len(search.countries) == 1 and languages else FALLBACK_LANGUAGE
        texts += search_words(search.fields[0], language)[0].split()
    return texts


def _sends(search: _Search, sought: Sought, part: int) -> str:
    """The question as the page of the site sends it. It wants to have every part."""
    known: Mapping[str, str] = _codes()["fields"]
    professions = [code for key in search.fields for code in known.get(key, "").split()]
    question = {
        "resultsPerPage": _PER,
        "page": part + 1,
        "sortSearch": "MOST_RECENT",
        "keywords": [
            {"keyword": text, "specificSearchCode": "TITLE"} for text in _words(search)
        ],
        "publicationPeriod": None,
        "occupationUris": [_PROFESSION.format(code) for code in dict.fromkeys(professions)],
        "skillUris": [],
        "requiredExperienceCodes": [],
        "positionScheduleCodes": [],
        "sectorCodes": [],
        "educationAndQualificationLevelCodes": [],
        "positionOfferingCodes": search.kinds if search.kinds == _KNOWN_KINDS else [],
        "locationCodes": _places(search, sought),
        "euresFlagCodes": [],
        "otherBenefitsCodes": [],
        "requiredLanguages": [],
        "minNumberPost": None,
        "sessionId": "x",
        "requestLanguage": "en",
    }  # fmt: skip
    return json.dumps(question)


def _place_in(country: str, code: str) -> str:
    """The region of a job as people call it, with its country."""
    known = _regions_by_code()
    named = (known.get(code[:length].lower()) for length in range(len(code), 2, -1))
    _, region = next(filter(None, named), ("", ""))
    name = region_name(country, region) if region else ""
    return ", ".join(filter(None, (name, english_name(country))))


def _places_of(entry: Mapping[str, Any]) -> tuple[str, ...]:
    letters = {code.upper(): country for country, code in _CODES.items()}
    places = []
    for key, codes in part_of(entry, "locationMap").items():
        country = letters.get(key, key)
        if country in _LANGUAGES:
            places += [_place_in(country, said(code)) for code in codes or [""]]
    return tuple(dict.fromkeys(places))


def _job_of(entry: Mapping[str, Any]) -> OpenJob:
    schedules = entry.get("positionScheduleCodes")
    kinds = [entry.get("positionOfferingCode"), *(schedules if isinstance(schedules, list) else [])]
    return OpenJob(
        title=said(entry.get("title")),
        url=_PAGE.format(said(entry.get("id"))),
        company=said(part_of(entry, "employer").get("name")),
        places=_places_of(entry),
        contract=" | ".join(_KINDS[kind] for kind in kinds if kind in _KINDS),
        posted_at=day_of(entry.get("creationDate")),
        text=prose_of(entry.get("description")),
    )


def _searches(sought: Sought) -> list[_Search]:
    """
    The questions for what somebody looks for. Germany and France have so many jobs that, asked
    together with Portugal, theirs would be the only ones among the newest.
    """
    known = _codes()["fields"]
    countries: list[_Keys] = [(one,) for one in sought.countries if one in _LANGUAGES] or [()]
    fields: list[_Keys] = [(key,) for key in sought.fields] or [()]
    chosen = set(sought.levels)
    beginners: tuple[ChosenLevel, ...] = tuple(x for x in LEVELS_WITH_WORDS if x in chosen)
    kinds: list[tuple[ChosenLevel, ...]] = [beginners]
    if beginners and len(beginners) < len(chosen):
        kinds = [(), beginners]
    if len(countries) * len(fields) * len(kinds) > _MOST_SEARCHES:
        coded = tuple(key for key in sought.fields if key in known)
        others = [(key,) for key in sought.fields if key not in known]
        fields = [*([coded] if coded else []), *others]
    if len(countries) * len(fields) * len(kinds) > _MOST_SEARCHES:
        countries = [tuple(one for group in countries for one in group)]
    return [_Search(*one) for one in product(countries, fields, kinds)][:_MOST_SEARCHES]


@dataclass(frozen=True)
class _Reading:
    """How far the site is read."""

    sought: Sought
    searches: Sequence[_Search]
    at: int = 0
    part: int = 0
    # How many jobs the searches before have in all.
    before: int = 0

    def ask(self) -> Ask:
        """What to ask next."""
        sends = _sends(self.searches[self.at], self.sought, self.part)
        return Ask(_SEARCH, self._read, sends=sends)

    def _read(self, answer: Answer) -> Asked | None:
        data = data_in(answer)
        entries = entries_in(data, "jvs")
        if entries is None:
            return None
        total = self.before + number_in(data.get("numberRecords"))
        then = None
        if len(entries) == _PER and self.part + 1 < _MOST_SEARCHES // len(self.searches):
            then = replace(self, part=self.part + 1)
        elif self.at + 1 < len(self.searches):
            then = replace(self, at=self.at + 1, part=0, before=total)
        oldest = (local_now().date() - _LONGEST_OPEN).isoformat()
        jobs = [job for job in map(_job_of, entries) if not job.posted_at or job.posted_at > oldest]
        return Asked(jobs, total, then.ask() if then else None, is_cut=True)


def eures_ask(sought: Sought) -> Ask:
    """What to ask for the newest jobs of what is `sought`."""
    return _Reading(sought, _searches(sought)).ask()
