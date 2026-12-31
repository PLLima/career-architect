"""
What somebody looks for, and whether a job is that. It says why a job is left out, so that
nothing disappears without a word.

A job is only left out for what it says. Most postings say nothing about their pay, and many
nothing about where the work is done: those stay, and `Judgment.open` names what the person has
to find out.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass, replace
from functools import cached_property
from typing import Final, Literal

from src.utils.job_fields import FIELDS, fields_in
from src.utils.job_levels import JobLevel, levels_of
from src.utils.job_places import Where, is_remote, where_is
from src.utils.job_terms import (
    AT_ONCE,
    NO_TERMS,
    ContractKind,
    Hours,
    JobTerms,
    Months,
    Pay,
    PayPeriod,
    Workplace,
    terms_in_lines,
)
from src.utils.job_text import TextFacts
from src.utils.latex_formatting import nfkd_key

LeftOutReason = Literal[
    "level", "field", "word", "country", "region", "workplace", "age", "company", "contract",
    "hours", "pay", "start", "duration", "experience", "language", "permit",
]  # fmt: skip
# With one of these, a job is not what somebody looks for at all. With another one, only a detail
# of it does not fit, so it is kept, and there again as soon as that wish changes.
_IS_SOMETHING_ELSE: Final = frozenset({"level", "field", "word", "country", "company"})
# What a job does not say, although it was asked for.
OpenPoint = Literal[
    "country", "region", "workplace", "age", "contract", "hours", "pay", "currency", "start",
    "duration", "experience", "remote_from",
]  # fmt: skip

# How often the pay of a period is paid in a year, with 35 hours a week.
_IN_A_YEAR: Final[dict[PayPeriod, float]] = {
    "hour": 1_820, "day": 220, "week": 52, "month": 12, "year": 1,
}  # fmt: skip


@dataclass(frozen=True)
class WantedPlace:
    """A whole country, or some regions of it, by their English names."""

    country: str
    regions: frozenset[str] = frozenset()


@dataclass(frozen=True)
class WantedPay:
    """What a job has to pay at least."""

    amount: float
    currency: str
    per: PayPeriod


@dataclass(frozen=True)
class Wanted:  # pylint: disable=too-many-instance-attributes
    """What somebody looks for. What is empty does not matter."""

    # Keys of `FIELDS`, and the words of the focus areas that are none of them.
    fields: frozenset[str]
    levels: frozenset[JobLevel]
    own_fields: Sequence[tuple[str, Collection[str]]] = ()
    places: tuple[WantedPlace, ...] = ()
    also: tuple[str, ...] = ()
    never: tuple[str, ...] = ()
    not_at: tuple[str, ...] = ()
    workplaces: frozenset[Workplace] = frozenset()
    # The first day on which a job can be posted, such as 2026-12-16.
    posted_since: str = ""
    contracts: frozenset[ContractKind] = frozenset()
    hours: frozenset[Hours] = frozenset()
    pay: WantedPay | None = None
    # The first and the last month in which it can start, each of them or neither.
    starts: tuple[str, str] = ("", "")
    # The month in which a job starts that starts at once.
    this_month: str = ""
    lasts: Months | None = None
    # The most years of experience that it can ask for.
    experience: int | None = None
    # The languages that it can ask for; `None` when these do not matter.
    languages: frozenset[str] | None = None
    # Whether a job is left out that is only for citizens, or sponsors no visa.
    needs_permit: bool = False

    @property
    def has_wish(self) -> bool:
        """Whether some field of work, or a word of a title, is looked for."""
        return bool(self.fields or self.own_fields or self.also)

    @cached_property
    def countries(self) -> frozenset[str]:
        """The countries of the places."""
        return frozenset(place.country for place in self.places)


@dataclass(frozen=True)
class SeenJob:  # pylint: disable=too-many-instance-attributes
    """What a list says about a job, and its page once that was read."""

    title: str
    contract: str = ""
    department: str = ""
    company: str = ""
    places: tuple[str, ...] = ()
    workplace: str = ""
    # The day on which it was posted, or else found, so that it is at least so old.
    posted_at: str = ""
    seen_at: str = ""
    # What its text says, once that is known.
    says: TextFacts | None = None


@dataclass(frozen=True)
class Judgment:  # pylint: disable=too-many-instance-attributes
    """Whether a job is shown, and what is known about it."""

    levels: tuple[JobLevel, ...]
    where: tuple[Where, ...] = ()
    terms: JobTerms = NO_TERMS
    # The names of the wanted fields that it is in, and whether its title says so.
    fields: tuple[str, ...] = ()
    is_in_title: bool = False
    # Why it is left out; empty when it is shown.
    left_out: LeftOutReason | Literal[""] = ""
    # What was asked for and is not said.
    open: tuple[OpenPoint, ...] = ()
    # Only its text can tell whether it is in one of the fields, and that was not read yet.
    needs_text: bool = False

    @property
    def is_something_else(self) -> bool:
        """Whether nobody has to keep the job for the time when a detail of the wishes changes."""
        return self.left_out in _IS_SOMETHING_ELSE


def _has_word(words: Collection[str], text: str) -> bool:
    plain = nfkd_key(text)
    return any(re.search(rf"(?<!\w){re.escape(nfkd_key(word))}(?!\w)", plain) for word in words)


def _names_of(keys: Collection[str], wanted: Wanted, title: str) -> tuple[str, ...]:
    """The wanted fields among these, by name, with the own ones that a title names."""
    own = [name for name, words in wanted.own_fields if _has_word(words, title)]
    known = (one.name for key, one in FIELDS.items() if key in keys and key in wanted.fields)
    return (*known, *own)


# -- One question after the other -----------------------------------------------------------------

type _Answer = tuple[LeftOutReason | Literal[""], tuple[OpenPoint, ...]]
_FITS: Final[_Answer] = ("", ())


def _place(job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    if not wanted.places:
        return _FITS
    if not known.where:
        has_regions = any(place.regions for place in wanted.places)
        return "", ("country", "region") if has_regions else ("country",)
    is_region_open = is_there = False
    for where in known.where:
        for place in wanted.places:
            if place.country != where.country:
                continue
            is_there = True
            if not place.regions or where.region in place.regions:
                return _FITS
            is_region_open = is_region_open or not where.region
    if is_region_open:
        return "", ("region",)
    if known.terms.workplace == "remote" or is_remote(job.places, job.workplace):
        # "Remote, USA" can mean from anywhere in the world, or only from there.
        return "", ("remote_from",)
    return ("region" if is_there else "country"), ()


def _workplace(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    said = known.terms.workplace
    if not wanted.workplaces or said in wanted.workplaces:
        return _FITS
    return ("workplace", ()) if said else ("", ("workplace",))


def _age(job: SeenJob, wanted: Wanted, _known: Judgment) -> _Answer:
    if not wanted.posted_since:
        return _FITS
    day = job.posted_at or job.seen_at
    if day and day < wanted.posted_since:
        return "age", ()
    return _FITS if job.posted_at else ("", ("age",))


def _contract(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    said = known.terms.contracts
    if not wanted.contracts or not wanted.contracts.isdisjoint(said):
        return _FITS
    return ("contract", ()) if said else ("", ("contract",))


def _hours(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    said = known.terms.hours
    if not wanted.hours or not wanted.hours.isdisjoint(said):
        return _FITS
    return ("hours", ()) if said else ("", ("hours",))


def _a_year(pay: Pay | WantedPay) -> float:
    return (pay.most if isinstance(pay, Pay) else pay.amount) * _IN_A_YEAR[pay.per]


def _pay(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    said = known.terms.pay
    if wanted.pay is None:
        return _FITS
    if said is None:
        return "", ("pay",)
    if said.currency != wanted.pay.currency:
        # Rates change every day, and the app does not know them.
        return "", ("currency",)
    return _FITS if _a_year(said) >= _a_year(wanted.pay) else ("pay", ())


def _start(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    first, last = wanted.starts
    said = known.terms.starts
    if not first and not last:
        return _FITS
    month = wanted.this_month if said == AT_ONCE else said
    # A month that is over is that of an earlier year, or of something else.
    if not month or month < wanted.this_month:
        return "", ("start",)
    return _FITS if month >= first and (not last or month <= last) else ("start", ())


def _duration(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    asked, said = wanted.lasts, known.terms.lasts
    if asked is None:
        return _FITS
    if said is None:
        return "", ("duration",)
    return _FITS if said.most >= asked.least and said.least <= asked.most else ("duration", ())


def _experience(_job: SeenJob, wanted: Wanted, known: Judgment) -> _Answer:
    said = known.terms.experience
    if wanted.experience is None:
        return _FITS
    if said is None:
        return "", ("experience",)
    return _FITS if said <= wanted.experience else ("experience", ())


def _languages(job: SeenJob, wanted: Wanted, _known: Judgment) -> _Answer:
    if wanted.languages is None or job.says is None:
        return _FITS
    asked = {*job.says.languages, *filter(None, [job.says.language])}
    return _FITS if asked <= wanted.languages else ("language", ())


def _permit(job: SeenJob, wanted: Wanted, _known: Judgment) -> _Answer:
    is_closed = job.says and (job.says.is_for_us_only or job.says.has_no_visa)
    return ("permit", ()) if wanted.needs_permit and is_closed else _FITS


_DETAILS: Final[tuple[Callable[[SeenJob, Wanted, Judgment], _Answer], ...]] = (
    _place, _age, _workplace, _contract, _hours, _pay, _start, _duration, _experience,
    _languages, _permit,
)  # fmt: skip


# -- The whole answer -----------------------------------------------------------------------------


def _known_about(job: SeenJob) -> Judgment:
    levels = levels_of(job.title, job.contract, job.department)
    if levels == ("unclear",) and job.says and job.says.is_internship:
        levels = ("internship",)
    terms = terms_in_lines(job.title, (job.workplace, job.contract, *job.places))
    if job.says:
        terms = terms.filled_from(job.says.terms)
    return Judgment(levels, where_is(job.places), terms)


def _something_else(job: SeenJob, wanted: Wanted, known: Judgment) -> LeftOutReason | None:
    """Why a job is not for the person, whatever it is about."""
    reasons: dict[LeftOutReason, bool] = {
        "level": "unclear" not in known.levels and wanted.levels.isdisjoint(known.levels),
        "word": _has_word(wanted.never, job.title),
        "country": _place(job, wanted, known)[0] == "country",
        "company": _has_word(wanted.not_at, job.company),
    }
    return next((reason for reason, is_so in reasons.items() if is_so), None)


def _in_a_field(job: SeenJob, wanted: Wanted, known: Judgment) -> Judgment:
    """Whether a job is in one of the fields, by its title, its department or its text."""
    named = fields_in(job.title)
    names = _names_of(named.fields, wanted, job.title)
    if names or _has_word(wanted.also, job.title):
        return replace(known, fields=names, is_in_title=True)
    if not named.says_nothing:
        return replace(known, left_out="field")
    by_department = _names_of(fields_in(job.department).fields, wanted, job.department)
    if job.says is None:
        return replace(known, fields=by_department, needs_text=not by_department)
    # In doubt, a job of the right level is shown.
    about = job.says.main_fields if "unclear" in known.levels else job.says.fields
    names = _names_of(about, wanted, "") or by_department
    return replace(known, fields=names, left_out="" if names else "field")


def judge(job: SeenJob, wanted: Wanted) -> Judgment:
    """Whether a job is what somebody looks for. Without a clear answer, it is not left out."""
    known = _known_about(job)
    if reason := _something_else(job, wanted, known):
        return replace(known, left_out=reason)
    judged = _in_a_field(job, wanted, known)
    if judged.left_out:
        return judged
    answers = [ask(job, wanted, judged) for ask in _DETAILS]
    return replace(
        judged,
        left_out=next((reason for reason, _ in answers if reason), ""),
        open=tuple(point for _, points in answers for point in points),
    )
