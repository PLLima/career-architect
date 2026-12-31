"""
Searches to open yourself: the job sites and employers that the app does not read, because they
refuse programs, show their jobs only in a browser or to people with an account, or cannot be read
yet. The app never asks these sites for anything. It prepares the address of a search for each
field and country that somebody looks for, and the person opens it in the browser.

The sites are in `src/data/closed_sites.tsv`. Many of the addresses could not be tried, since the
site refuses programs. The file says which ones, and so does the app.
"""

from __future__ import annotations

from collections.abc import Collection, Iterator, Mapping, Sequence
from dataclasses import dataclass
from itertools import product
from pathlib import Path
from typing import Final, Literal, cast, get_args

from src.utils.count_of import count_of
from src.utils.job_fields import FIELDS
from src.utils.job_levels import CHOSEN_LEVELS, ChosenLevel
from src.utils.narrowed_lists import Sought, english_name
from src.utils.search_address import filled, leaves_open
from src.utils.search_words import (
    FALLBACK_LANGUAGE,
    LEVELS_WITH_WORDS,
    search_languages,
    search_words,
)

SITES_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "closed_sites.tsv"
Kind = Literal["job_site", "employer"]
Why = Literal["closed", "browser_only", "account", "unread"]
# How a site combines words: any of several, with nothing or AND between two groups of them, or
# only the name of one profession.
Combines = Literal["", "or", "and", "one"]
# More of them for one site would only hide each other.
MOST_SEARCHES: Final = 40

# -- The file -------------------------------------------------------------------------------------


@dataclass(frozen=True)
class ClosedSite:  # pylint: disable=too-many-instance-attributes
    """A site that a person opens, as the file describes it."""

    key: str
    name: str
    kind: Kind
    sectors: tuple[str, ...]
    # Keys of `FIELDS`; empty is every field.
    fields: tuple[str, ...]
    # Two letters each, with the address of the site for this country if it has several. Empty is
    # the whole world.
    countries: Mapping[str, str]
    # Empty is every kind of job.
    kinds: tuple[ChosenLevel, ...]
    # Empty is the language of each country.
    languages: tuple[str, ...]
    url: str
    # The address of a search; empty when only the page of the site can search.
    search: str
    # What the address has for a kind of job: more of its query, or another address.
    levels: Mapping[str, str]
    words: Combines
    why: Why
    is_tried: bool
    note: str

    @property
    def asks_country(self) -> bool:
        """Whether a search is about one country."""
        return "country" in leaves_open(self.search) or "{site}" in self.search


def _pairs(cell: str) -> dict[str, str]:
    """`FR=fr.example.com BE` as a mapping; what has no value has an empty one."""
    return {key: value for key, _, value in (part.partition("=") for part in cell.split())}


def _site_of(cells: Mapping[str, str]) -> ClosedSite:
    return ClosedSite(
        key=cells["key"],
        name=cells["name"],
        kind=cast("Kind", cells["kind"]),
        sectors=tuple(cells["sectors"].split()),
        fields=tuple(cells["fields"].split()),
        countries=_pairs(cells["countries"]),
        kinds=tuple(level for level in CHOSEN_LEVELS if level in cells["kinds"].split()),
        languages=tuple(cells["languages"].split()),
        url=cells["url"],
        search=cells["search"],
        levels=_pairs(cells["levels"]),
        words=cast("Combines", cells["words"]),
        why=cast("Why", cells["why"]),
        is_tried=cells["is_tried"] == "yes",
        note=cells["note"],
    )


def read_sites(text: str) -> Iterator[ClosedSite]:
    """The sites of a file in the form of `SITES_FILE`."""
    lines = (line.split("\t") for line in text.splitlines() if not line.startswith("#"))
    names = next(lines, [])
    for cells in lines:
        yield _site_of(dict(zip(names, cells, strict=True)))


CLOSED_SITES: Final = tuple(read_sites(SITES_FILE.read_text(encoding="utf-8")))
# The reasons, for whoever checks the file.
REASONS: Final[tuple[Why, ...]] = get_args(Why)

# -- What somebody looks for ----------------------------------------------------------------------

# The language in which most jobs of a country are written, or the one that a search there finds
# the most with; English in all others.
_COUNTRIES_BY_LANGUAGE: Final = {
    "ar": "EG IQ JO LY PS SA SD SY YE",
    "bg": "BG",
    "cs": "CZ",
    "da": "DK FO GL",
    "de": "AT CH DE LI",
    "el": "CY GR",
    "es": "AR BO CL CO CR CU DO EC ES GQ GT HN MX NI PA PE PR PY SV UY VE",
    "fi": "FI",
    "fr": "BE BF BI BJ CD CF CG CI CM DJ DZ FR GA GF GN GP HT KM LU MA MC MG ML MQ NC NE PF RE SN "
    "TD TG TN YT",
    "he": "IL",
    "hr": "BA HR ME RS",
    "hu": "HU",
    "id": "ID",
    "it": "IT SM VA",
    "ja": "JP",
    "ko": "KR",
    "nb": "NO SJ",
    "nl": "NL SR",
    "pl": "PL",
    "pt": "AO BR CV GW MZ PT ST TL",
    "ro": "MD RO",
    "ru": "BY KG KZ RU",
    "sk": "SK",
    "sv": "AX SE",
    "th": "TH",
    "tr": "TR",
    "uk": "UA",
    "vi": "VN",
    "zh": "CN",
    "zh-tw": "HK MO TW",
}
_LANGUAGE_OF: Final = {
    country: language
    for language, countries in _COUNTRIES_BY_LANGUAGE.items()
    for country in countries.split()
}
# What employers of a sector mostly look for. Nearly every large one has an accountant, too, but
# then all employers of the world would fit whoever looks for that. A recruitment agency has jobs
# in every field.
FIELDS_BY_SECTOR: Final = {
    "aerospace": "mechanical electrical low_level software manufacturing",
    "ai": "software data machine_learning architecture",
    "banking": "banking_investment finance insurance quant legal data customer_service",
    "building": "civil architecture_urban trades real_estate project",
    "chips": "low_level electrical software manufacturing science",
    "consulting": "consulting finance project software data",
    "cyber": "security software architecture",
    "education": "education science administration",
    "energy": "energy_environment electrical mechanical trades chemical",
    "food": "hospitality manufacturing logistics agriculture_animals retail",
    "games": "games software design arts",
    "health": "health_care social_care life_sciences administration",
    "industry": "manufacturing mechanical electrical chemical trades logistics",
    "legal": "legal",
    "logistics": "logistics driving",
    "marketing": "marketing design media_writing",
    "media": "media_writing arts marketing design",
    "mobility": "mechanical electrical manufacturing driving trades low_level software",
    "nonprofit": "social_care project public_service health_care",
    "pharma": "life_sciences chemical science health_care manufacturing",
    "public": "public_service administration protection legal",
    "research": "science life_sciences education",
    "retail": "retail sales logistics marketing customer_service",
    "software": "software data machine_learning architecture security product design",
    "staffing": "",
    "telecom": "architecture software electrical customer_service sales",
    "trading": "quant finance software data banking_investment",
    "travel": "hospitality driving customer_service sport_beauty",
}


def fields_of(site: ClosedSite) -> frozenset[str]:
    """The fields in which a site mostly has jobs; none is every field."""
    if site.fields or site.kind == "job_site":
        return frozenset(site.fields)
    held = [FIELDS_BY_SECTOR[sector].split() for sector in site.sectors]
    return frozenset(key for keys in held for key in keys) if all(held) else frozenset()


def _fits(wanted: Collection[str], held: Collection[str]) -> bool:
    """Whether two choices have something in common; an empty one is everything."""
    return not wanted or not held or not set(wanted).isdisjoint(held)


def is_wanted(site: ClosedSite, sought: Sought) -> bool:
    """Whether a site can have jobs that somebody looks for."""
    is_there = _fits(sought.countries, site.countries)
    return is_there and _fits(sought.fields, fields_of(site)) and _fits(sought.levels, site.kinds)


# -- Words ----------------------------------------------------------------------------------------

# Other names for a kind of job, for the sites that find any of several words. No filter of a site
# is used there: employers often leave out for whom a job is, and a filter would hide it.
_OTHER_NAMES: Final[Mapping[ChosenLevel, tuple[str, ...]]] = {
    "internship": ("intern",),
    "apprenticeship": ("apprentice",),
    "student_job": ("working student",),
    "graduate": ("junior",),
    "senior": ("senior",),
    "lead": ("head", "director", "lead"),
    "doctoral": ("doctoral", "postdoc"),
    "volunteering": ("volunteering",),
}


def _language(site: ClosedSite, country: str) -> str:
    """In which language a site is searched for jobs in a country."""
    # A site for one country is asked for nothing else.
    country = country or (next(iter(site.countries)) if len(site.countries) == 1 else "")
    its_own = _LANGUAGE_OF.get(country, FALLBACK_LANGUAGE)
    return its_own if not site.languages or its_own in site.languages else site.languages[0]


def _any_of(words: Collection[str]) -> str:
    return f"({' OR '.join(f'"{word}"' if ' ' in word else word for word in words)})"


def _alternatives(key: str, language: str) -> list[str]:
    """The best words in the language of a country, and in English: many jobs are in English."""
    words = (*search_words(key, language)[:3], *search_words(key, FALLBACK_LANGUAGE)[:2])
    return list(dict.fromkeys(words))


def _group(site: ClosedSite, field: str, sought: Sought, language: str) -> str:
    """The words for a site that finds any of several: (nurse OR doctor) (intern OR internship)."""
    # Whoever looks for jobs with experience, too, is not helped by words that leave them out.
    levels = [] if "regular" in sought.levels else sought.levels
    kinds = [
        word
        for level in levels
        for word in (
            *(_alternatives(level, language) if level in LEVELS_WITH_WORDS else ()),
            *_OTHER_NAMES[level],
        )
    ]
    groups = [_alternatives(field, language) if field else [], list(dict.fromkeys(kinds))]
    return (" AND " if site.words == "and" else " ").join(_any_of(x) for x in groups if x)


def _kinds(site: ClosedSite, sought: Sought) -> list[ChosenLevel]:
    """The kinds of jobs that a site has to be searched for, each by its name or by a filter."""
    named: list[ChosenLevel] = [one for one in LEVELS_WITH_WORDS if one in sought.levels]
    is_all_it_has = bool(site.kinds) and set(site.kinds) <= set(named)
    if len(named) < len(sought.levels) or is_all_it_has or site.words:
        return []
    return [level for level in named if not site.kinds or level in site.kinds]


# -- Searches -------------------------------------------------------------------------------------


@dataclass(frozen=True)
class PreparedSearch:
    """The address of a search, for a person to open."""

    label: str
    # The name of a field, or empty for all jobs.
    field: str
    # The English name of a country, or empty when the search is about no single one.
    country: str
    url: str


@dataclass(frozen=True)
class SearchSite:  # pylint: disable=too-many-instance-attributes
    """A site that a person opens, with the searches for what this person looks for."""

    key: str
    name: str
    kind: Kind
    sectors: tuple[str, ...]
    # Names, not keys; none is every field.
    fields: tuple[str, ...]
    # English names; none is the whole world.
    countries: tuple[str, ...]
    # Keys of `CHOSEN_LEVELS`; none is every kind.
    kinds: tuple[ChosenLevel, ...]
    is_wanted: bool
    searches: tuple[PreparedSearch, ...]
    # Its start page, always there.
    url: str
    why: Why
    # Whether somebody could try the address of its searches, or its start page if it has none.
    is_tried: bool
    note: str


_KIND_NAMES: Final[Mapping[str, str]] = {
    "internship": "Internships",
    "apprenticeship": "Apprenticeships",
    "student_job": "Student jobs",
    "graduate": "Jobs for graduates",
    "doctoral": "Doctorates",
    "volunteering": "Volunteering",
}


def _words(site: ClosedSite, sought: Sought, field: str, kind: str, language: str) -> str:
    """What a site is searched for, as its search wants it."""
    if site.words in ("or", "and"):
        return _group(site, field, sought, language)
    by_name = "" if kind in site.levels else kind
    return " ".join(search_words(key, language)[0] for key in (by_name, field) if key)


def _address(site: ClosedSite, country: str, kind: str, words: str) -> str:
    """The address of a search; empty when it needs words and there are none."""
    form, more = site.search, site.levels.get(kind, "")
    if more.startswith("https://"):
        form = more
    elif more:
        form = f"{form}{'&' if '?' in form else '?'}{more}"
    if not words and "words" in leaves_open(form.partition("?")[0]):
        return ""
    of_country = site.countries.get(country) or next(iter(site.countries.values()), "")
    values = {"words": words, "country": english_name(country)}
    return filled(form.replace("{site}", of_country), values)


def _label(field: str, country: str, kind: str) -> str:
    """What a search is about: "Hospitals and Health Care · France"."""
    what = "" if field or kind else "All jobs"
    return " · ".join(filter(None, (what, field, country, _KIND_NAMES.get(kind, ""))))


def _in_country(site: ClosedSite, sought: Sought, country: str) -> Iterator[PreparedSearch]:
    """The searches of a site in one country, or everywhere without one."""
    language = _language(site, country)
    # In a language that the app does not know, any words would be the wrong ones.
    has_words = "words" in leaves_open(site.search) and language in search_languages()
    fields = [key for key in sought.fields if has_words and _fits((key,), site.fields)]
    kinds: list[str] = [kind for kind in _kinds(site, sought) if has_words or kind in site.levels]
    for field, kind in product(fields or [""], kinds or [""]):
        words = _words(site, sought, field, kind, language) if has_words else ""
        url = _address(site, country, kind, words)
        if url and url != site.url:
            name = FIELDS[field].name if field else ""
            where = english_name(country)
            yield PreparedSearch(_label(name, where, kind), name, where, url)


def _searches(site: ClosedSite, sought: Sought) -> Sequence[PreparedSearch]:
    """The searches of a site for each country, field and kind of job that somebody looks for."""
    fits = _fits(sought.countries, site.countries) and _fits(sought.fields, site.fields)
    if not site.search or not fits:
        return ()
    countries = [one for one in sought.countries if _fits((one,), site.countries)]
    if not site.asks_country or not countries:
        countries = [""]
    found = (search for country in countries for search in _in_country(site, sought, country))
    # Two fields can have the same word.
    return tuple({search.url: search for search in found}.values())


def _prepared(site: ClosedSite, sought: Sought) -> SearchSite:
    searches = _searches(site, sought)
    count = count_of(len(searches), "search", "searches")
    cut = f"These are the first {MOST_SEARCHES} of {count}." if searches[MOST_SEARCHES:] else ""
    return SearchSite(
        key=site.key,
        name=site.name,
        kind=site.kind,
        sectors=site.sectors,
        fields=tuple(FIELDS[key].name for key in site.fields),
        countries=tuple(map(english_name, site.countries)),
        kinds=site.kinds,
        is_wanted=is_wanted(site, sought),
        searches=tuple(searches[:MOST_SEARCHES]),
        url=site.url,
        why=site.why,
        is_tried=site.is_tried,
        note=" ".join(filter(None, (site.note, cut))),
    )


def search_sites(sought: Sought) -> list[SearchSite]:
    """Every site that a person can open, with its searches for what is `sought`."""
    return [_prepared(site, sought) for site in CLOSED_SITES]
