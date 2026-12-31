"""
Where the Job Digest looks: employers with an open list of their jobs, and sites with the jobs of
many employers that let programs read them (`many_employers.py`). For the others there are
searches that a person opens (`open_yourself.py`).

The employers are data (`src/data/job_sources.tsv`): how the list of each is read, what it does,
and in which countries and fields it had jobs. Every list there was read by the app itself, and
`scripts/check_job_sources.py` does it again. A look asks only the lists that can have something
for a person, so what the file says about countries and fields decides how long it takes.
"""

from __future__ import annotations

from collections.abc import Collection, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Final
from urllib.parse import urlsplit

from src.utils.many_employers import EVERYWHERE, JOB_SITES, JobSite
from src.utils.narrowed_lists import Sought, with_country

CATALOG: Final = Path(__file__).parents[1] / "data" / "job_sources.tsv"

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
    # not known, and `EVERYWHERE` stands for all, also for those in which it had none yet.
    countries: tuple[str, ...] = ()
    # The keys of the fields in which it had jobs, those with the most first. None is not known.
    fields: tuple[str, ...] = ()
    # The country of its jobs that name no place, when it has jobs in only one.
    home: str = ""
    # Whether its jobs are those of the employer that it is named after.
    is_employer: bool = True
    # What a site asks to be named with, next to its jobs.
    credit: str = ""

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


# -- Sites with the jobs of many employers ---------------------------------------------------------


def _as_source(site: JobSite) -> Source:
    only = site.countries[0] if len(site.countries) == 1 else ""
    return Source(
        site.key,
        site.name,
        site.url,
        system=site.system,
        sectors=(MANY,),
        countries=site.countries,
        fields=site.fields,
        home="" if only == EVERYWHERE else only,
        is_employer=False,
        credit=site.credit,
    )


SOURCES: Final = (*map(_as_source, JOB_SITES), *EMPLOYERS)
# Sites that are not read any more, by the keys under which their jobs are stored: stage.fr does
# not want programs to copy its offers. What was found there stays until nobody needs it.
FORMER: Final = {"stage.fr": "stage.fr"}
