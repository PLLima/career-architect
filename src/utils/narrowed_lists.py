"""
Lists that are too long to be read to their end: what they are asked for instead, which is the
newest jobs in the countries that somebody looks for (`career_sites.py`, `company_sites.py`).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from typing import Any, Final
from urllib.parse import quote

from src.utils.country_names import COUNTRY_NAMES
from src.utils.job_boards import Ask, Asked
from src.utils.job_levels import ChosenLevel
from src.utils.local_time import ENGLISH_MONTHS
from src.utils.open_jobs import day_of
from src.utils.places import places_named
from src.utils.site_answers import Answer

# From one list, for each country that somebody looks for.
MOST_JOBS: Final = 300


@dataclass(frozen=True)
class Sought:
    """What somebody looks for, as far as a site can be asked for it."""

    # The two letters of the countries; none is every country.
    countries: tuple[str, ...] = ()
    # Regions of these countries, as the two letters of the country and the code of the region
    # in `places.tsv`. A country without one counts as a whole.
    regions: tuple[tuple[str, str], ...] = ()
    # Keys of `FIELDS`; none is every field.
    fields: tuple[str, ...] = ()
    # Kinds of jobs, as `CHOSEN_LEVELS` names them; none is every kind.
    levels: tuple[ChosenLevel, ...] = ()

    @property
    def internships(self) -> bool:
        """Whether internships are looked for, which the newest jobs of a large list can hide."""
        return "internship" in self.levels


ANYTHING: Final = Sought()


def english_name(country: str) -> str:
    """How sites in English call a country, by its two letters; "" without one."""
    return COUNTRY_NAMES[country][0] if country else ""


def with_country(url: str, country: str) -> str:
    """An address with the name of a country where it says `{country}`, or without that part."""
    if country:
        return url.replace("{country}", quote(english_name(country)))
    without = re.sub(r"(?<=[?&])[\w\[\]]+=\{country\}&?", "", url)
    return without.rstrip("?&")


def countries_among(shown: Iterable[str], sought: Sought) -> list[str]:
    """Those names of countries, as a site writes them, that mean one that is looked for."""
    return [
        name
        for name in shown
        if any(p.kind == "country" and p.country in sought.countries for p in places_named(name))
    ]


def is_country(name: str) -> bool:
    """Whether a name is that of a country."""
    return any(place.kind == "country" for place in places_named(name))


def after(start: int, step: int, count: int) -> int | None:
    """Where the next part of a list begins; None after the last one that is read."""
    return start + step if step and start + step < min(count, MOST_JOBS) else None


def number_in(value: Any) -> int:
    """A number in the data of a site, or 0."""
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


_ENGLISH_DAY = re.compile(r"([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), ?(\d{4})")
_MONTHS: Final = [month[:3] for month in ENGLISH_MONTHS]


def day_in_words(text: str) -> str:
    """A day as sites in English write it: "December 30, 2026", "Dec 30, 2026"."""
    found = _ENGLISH_DAY.search(" ".join(text.split()))
    if not found or found[1] not in _MONTHS:
        return day_of(text)
    return f"{found[3]}-{_MONTHS.index(found[1]) + 1:02}-{int(found[2]):02}"


def in_turn(asks: Sequence[Ask], before: int = 0) -> Ask | None:
    """
    Several lists as if they were one, such as those of three countries. `before` is how many
    jobs the lists have that were read before.
    """
    if not asks:
        return None
    first, *others = asks

    def read(answer: Answer) -> Asked | None:
        asked = first.read(answer)
        if asked is None:
            return None
        total = before + asked.total
        then = in_turn([asked.then, *others], before) if asked.then else in_turn(others, total)
        return replace(asked, total=total, then=then)

    return replace(first, read=read)
