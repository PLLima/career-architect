"""
Where the Job Digest looks: employers with an open list of their jobs, sites with the jobs of
many employers that let programs read them, and prepared searches for the sites that do not.

The employers are data (`src/data/job_sources.tsv`): how the list of each is read, what it does,
and in which countries and fields it had jobs. Every list there was read by the app itself, and
`scripts/check_job_sources.py` does it again. A look asks only the lists that can have something
for a person, so what the file says about countries and fields decides how long it takes.
"""

from __future__ import annotations

from collections.abc import Collection, Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final
from urllib.parse import quote, urlencode, urlsplit

from src.utils.job_levels import JobLevel
from src.utils.narrowed_lists import Sought, with_country

CATALOG: Final = Path(__file__).parents[1] / "data" / "job_sources.tsv"

# What stands for every country, also the ones in which a list had no job yet.
EVERYWHERE: Final = "*"
# A list of the person, and a site with the jobs of many employers.
OWN: Final = "own"
MANY: Final = "job_sites"
# The chapters of the lists, by their names, in the order in which they are shown. The first
# sector of an employer decides its chapter.
SECTORS: Final = {
    OWN: "Added by you",
    MANY: "Job sites with many employers",
    "health": "Health and care",
    "education": "Education",
    "public": "Public service",
    "nonprofit": "Charities and international organizations",
    "research": "Research",
    "building": "Building and real estate",
    "industry": "Industry and engineering",
    "energy": "Energy and environment",
    "mobility": "Cars, trains and bicycles",
    "aerospace": "Aerospace and defense",
    "logistics": "Transport and logistics",
    "retail": "Shops and consumer goods",
    "food": "Food and restaurants",
    "travel": "Hotels, travel and leisure",
    "media": "Media, culture and sports",
    "marketing": "Marketing and design",
    "games": "Video games",
    "banking": "Banks, insurance and payments",
    "trading": "Trading and investment",
    "consulting": "Consulting and accounting",
    "legal": "Law",
    "staffing": "Recruitment agencies",
    "pharma": "Medicines and medical devices",
    "software": "Software and internet",
    "ai": "Artificial intelligence and robotics",
    "cyber": "Cybersecurity",
    "chips": "Computer chips and electronics",
    "telecom": "Telephone and internet providers",
}
# In how many countries one list with a search for each country is asked at most.
_MOST_COUNTRIES: Final = 3


@dataclass(frozen=True)
class Source:  # pylint: disable=too-many-instance-attributes
    """A list of jobs, or several of them at the same site."""

    key: str
    # "Toshiba · 東芝": as a person here knows it, and as it is called at home.
    name: str
    # Its list. `{country}` stands where the name of a country belongs.
    url: str
    # How the list is read, when its address does not say it (`job_harvest.py`).
    system: str = ""
    # Keys of `SECTORS`, the most important one first.
    sectors: tuple[str, ...] = (OWN,)
    # The two letters of the countries in which it had jobs, those with the most first. None is
    # not known, and `EVERYWHERE` stands for more than there are here.
    countries: tuple[str, ...] = ()
    # The keys of the fields in which it had jobs, those with the most first. None is not known.
    fields: tuple[str, ...] = ()
    # The country of its jobs that name no place, when it has jobs in only one.
    home: str = ""
    # Whether its jobs are those of the employer that it is named after.
    is_employer: bool = True

    @property
    def employer(self) -> str:
        """The name of the company whose jobs these are, or nothing."""
        return self.name.split(" · ")[0] if self.is_employer else ""

    @property
    def page(self) -> str:
        """What a person opens to see the same list."""
        if self.system == "sitemap":
            address = urlsplit(self.url)
            return f"{address.scheme}://{address.netloc}/"
        return with_country(self.url, "")

    def lists_for(self, sought: Sought) -> tuple[str, ...]:
        """The addresses of the lists that hold the jobs of what is sought."""
        if "{country}" not in self.url:
            return (self.url,)
        chosen = [one for one in sought.countries if self.has_jobs_in((one,))]
        return tuple(with_country(self.url, one) for one in chosen[:_MOST_COUNTRIES] or [""])

    def every_list(self) -> tuple[str, ...] | None:
        """All lists that it can have, or `None` when nobody can say it."""
        is_known = self.sectors[0] != MANY and "{country}" not in self.url
        return (self.url,) if is_known else None

    def has_jobs_in(self, countries: Collection[str]) -> bool:
        """Whether it can have jobs in one of these countries; none of them is every country."""
        is_open = not countries or not self.countries or EVERYWHERE in self.countries
        return is_open or not set(countries).isdisjoint(self.countries)

    def has_jobs_about(self, fields: Collection[str]) -> bool:
        """Whether it had jobs in one of these fields; none of them is every field."""
        return not fields or not self.fields or not set(fields).isdisjoint(self.fields)


# -- Employers ------------------------------------------------------------------------------------

COLUMNS: Final = ("key", "system", "url", "name", "sectors", "countries", "fields", "home")


def _several(cell: str) -> tuple[str, ...]:
    return tuple(cell.split(",")) if cell else ()


def read_catalog(path: Path = CATALOG) -> Iterator[Source]:
    """The employers of the file, one in each line below the names of its columns."""
    with path.open(encoding="utf-8") as lines:
        next(lines, None)
        for line in lines:
            key, system, url, name, sectors, countries, fields, home = line.rstrip("\n").split("\t")
            yield Source(
                key, name, url, system, _several(sectors), _several(countries), _several(fields),
                home,
            )  # fmt: skip


EMPLOYERS: Final = tuple(read_catalog())

SOURCES: Final = EMPLOYERS
# Sites that are not read any more, by the keys under which their jobs are stored: stage.fr does
# not want programs to copy its offers. What was found there stays until nobody needs it.
FORMER: Final = {"stage.fr": "stage.fr"}

# -- Prepared searches ----------------------------------------------------------------------------

# Words, and not the filters of a site: employers often leave out for whom a job is, and a filter
# would hide it then.
_LEVEL_WORDS: Final[dict[JobLevel, tuple[str, ...]]] = {
    "internship": ("intern", "internship", "stage", "stagiaire"),
    "apprenticeship": ("apprentice", "alternance", "apprenti"),
    "student_job": ("working student", "student job", "Werkstudent"),
    "graduate": ("graduate", "junior", "VIE"),
    "regular": (),
    "senior": ("senior",),
    "lead": ("head", "director", "lead"),
    "doctoral": ("PhD", "doctoral", "postdoc"),
    "volunteering": ("volunteer", "bénévole"),
}
_SEARCH_WORDS: Final = {
    "quant": ("quantitative", "quant", "trading"),
    "machine_learning": ("machine learning", "deep learning", "intelligence artificielle"),
    "data": ("data scientist", "data engineer", "data analyst"),
    "software": ("software engineer", "software developer", "développeur"),
    "architecture": ("cloud engineer", "devops", "software architect"),
    "low_level": ("embedded", "C++", "systèmes embarqués"),
    "security": ("cybersecurity", "cybersécurité"),
}
_INDEED: Final = {
    "Belgium": "be", "Brazil": "br", "Canada": "ca", "France": "fr", "Germany": "de",
    "Ireland": "ie", "Italy": "it", "Netherlands": "nl", "Portugal": "pt", "Singapore": "sg",
    "Spain": "es", "Switzerland": "ch", "United Kingdom": "uk",
}  # fmt: skip


@dataclass(frozen=True)
class PreparedSearch:
    """A search that a person opens at a site which lets no program read its list."""

    site: str
    # A key of `FIELDS`.
    field: str
    # The English name of a country, or empty for a search without one.
    country: str
    url: str


def _any_of(words: Sequence[str]) -> str:
    return f"({' OR '.join(f'"{word}"' if ' ' in word else word for word in words)})"


def _linkedin(words: Sequence[str], levels: Sequence[str], country: str) -> str:
    asked = " AND ".join(_any_of(part) for part in (words, levels) if part)
    # Those of the last week, the newest first.
    query = {"keywords": asked, "f_TPR": "r604800", "sortBy": "DD"}
    place = {"location": country} if country else {}
    return f"https://www.linkedin.com/jobs/search/?{urlencode({**query, **place})}"


def _indeed(words: Sequence[str], levels: Sequence[str], country: str) -> str:
    asked = " ".join(_any_of(part) for part in (words, levels) if part)
    query = urlencode({"q": asked, "sort": "date", "fromage": "7"})
    return f"https://{_INDEED.get(country, 'www')}.indeed.com/jobs?{query}"


def _welcome_to_the_jungle(words: Sequence[str], levels: Sequence[str], _country: str) -> str:
    query = quote(" ".join((*levels[2:3], words[0])))
    return f"https://www.welcometothejungle.com/fr/jobs?query={query}&sortBy=mostRecent"


def _workable(words: Sequence[str], levels: Sequence[str], country: str) -> str:
    query = {"query": " ".join((words[0], *levels[1:2])), "location": country}
    asked = urlencode({key: value for key, value in query.items() if value})
    return f"https://jobs.workable.com/search?{asked}"


# With the countries whose jobs a site has; none is every country.
_SEARCHES: Final = (
    ("LinkedIn", _linkedin, frozenset[str]()),
    ("Indeed", _indeed, frozenset(_INDEED)),
    ("Welcome to the Jungle", _welcome_to_the_jungle, frozenset({"France"})),
    ("Workable", _workable, frozenset[str]()),
)

# How these sites are called wherever somebody chooses one of them.
SEARCH_SITES: Final = tuple(site for site, _, _ in _SEARCHES)


def searches_for(
    fields: Collection[str], levels: Collection[JobLevel], countries: Sequence[str]
) -> list[PreparedSearch]:
    """The searches to open for what somebody looks for, site by site."""
    named = [word for level, words in _LEVEL_WORDS.items() if level in levels for word in words]
    # Whoever looks for jobs with experience, too, is not helped by words that leave them out.
    level_words = [] if "regular" in levels else named
    return [
        PreparedSearch(site, field, country, address(words, level_words, country))
        for site, address, known in _SEARCHES
        for country in (tuple(countries[:_MOST_COUNTRIES]) or ("",))
        if not (known and country) or country in known
        for field, words in _SEARCH_WORDS.items()
        if field in fields
    ]
