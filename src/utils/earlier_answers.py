"""
What a person answered before documents were written, suggested when it is asked again.

A suggestion only fills in the field of a question, where it can be read and changed, and says
which answer it is. One that may not be true any more, or not for this position, is not made:
a day that has passed, the length of another kind of contract, the right to work in another
country, and the reasons for another company.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date

from src.utils.clarification_detector import (
    MONTH_PATTERN,
    ClarificationQuestion,
    ContractKind,
    contract_kind,
)
from src.utils.countries import country_name
from src.utils.entry_checks import MONTHS
from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import format_localized_full_date

_YEAR_RE = re.compile(r"\b20\d{2}\b")
_NUMBERED_MONTH_RE = re.compile(r"\b(20\d{2})-(0[1-9]|1[0-2])(?:-\d{2})?\b")
_MONTH_RE = re.compile(rf"\b{MONTH_PATTERN}\b", re.IGNORECASE)
# How each month starts in English, French and Portuguese, without accents.
_MONTH_STARTS = (
    ("jan",), ("feb", "fev"), ("mar",), ("apr", "avr", "abr"), ("may", "mai"), ("jun", "juin"),
    ("jul", "juil"), ("aug", "aou", "ago"), ("sep", "set"), ("oct", "out"), ("nov",),
    ("dec", "dez"),
)  # fmt: skip


def _folded(name: str) -> str:
    return " ".join(nfkd_key(name).split())


@dataclass(frozen=True)
class AskedPosition:
    """The position that a question was asked for."""

    company: str
    title: str
    country: str
    contract: ContractKind

    @classmethod
    def of(cls, company: str, title: str, country: str, description: str) -> AskedPosition:
        """A position with the contract that its posting offers."""
        return cls(company, title, country, contract_kind(title, description))

    def is_at(self, other: AskedPosition) -> bool:
        """Whether both are at one company, which has a name."""
        return bool(_folded(self.company)) and _folded(self.company) == _folded(other.company)

    def is_same(self, other: AskedPosition) -> bool:
        """Whether both are one position, however its names were typed."""
        return self.is_at(other) and _folded(self.title) == _folded(other.title)

    def is_in(self, other: AskedPosition) -> bool:
        """Whether both are in one country, which is known."""
        here, there = (_folded(country_name(one.country)) for one in (self, other))
        return bool(here) and here == there


@dataclass(frozen=True)
class EarlierAnswer:
    """An answer that is stored with an application."""

    # The label of the question, which stays the same for every position.
    question: str
    answer: str
    position: AskedPosition
    given_on: date

    @property
    def source(self) -> str:
        """Where a suggestion comes from, as the person reads it."""
        day = format_localized_full_date("en", self.given_on)
        title = self.position.title or "a position"
        return f"Suggested from your answer for {title} at {self.position.company} on {day}."


def _month_number(name: str) -> int:
    key = nfkd_key(name)
    return next(n for n, starts in enumerate(_MONTH_STARTS, 1) if key.startswith(starts))


def is_ahead(answer: str, today: date) -> bool:
    """
    Whether everything a start date names is still to come: later than this month, since
    nobody plans to start in one that is under way. Without a year, that cannot be said.
    """
    text = _NUMBERED_MONTH_RE.sub(lambda day: f"{MONTHS[int(day[2]) - 1]} {day[1]}", answer)
    years = [int(year) for year in _YEAR_RE.findall(text)]
    if not years or min(years) != today.year:
        return bool(years) and min(years) > today.year
    until_this_year = text[: text.rindex(str(today.year))]
    months = [_month_number(name) for name in _MONTH_RE.findall(until_this_year)]
    return bool(months) and min(months) > today.month


# When an earlier answer can be true for another position, by the question it answers.
_CAN_BE_TRUE: dict[str, Callable[[EarlierAnswer, AskedPosition, date], bool]] = {
    "preferred_start_date": lambda earlier, now, today: (
        earlier.position.contract == now.contract and is_ahead(earlier.answer, today)
    ),
    "preferred_duration": lambda earlier, now, _: earlier.position.contract == now.contract,
    "role_motivation": lambda earlier, now, _: earlier.position.is_at(now),
    "relocation_or_authorization": lambda earlier, now, _: earlier.position.is_in(now),
}


def suggest_answers(
    questions: Iterable[ClarificationQuestion],
    position: AskedPosition,
    earlier: Sequence[EarlierAnswer],
    today: date,
) -> list[ClarificationQuestion]:
    """
    The questions with what the person answered before (`earlier`, the last answer first).
    What was said for this very position comes before what was said for another one since.
    """

    def suggested(question: ClarificationQuestion) -> ClarificationQuestion:
        can_be_true = _CAN_BE_TRUE.get(question.id, lambda *_: False)
        given = [one for one in earlier if _folded(one.question) == _folded(question.label)]
        fitting = [one for one in given if can_be_true(one, position, today)]
        if not fitting:
            return question
        best = next((one for one in fitting if one.position.is_same(position)), fitting[0])
        return replace(question, suggested_default=best.answer, suggestion_source=best.source)

    return [suggested(question) for question in questions]
