"""
What somebody looks for in the Job Digest, as it is entered and stored. Everything but the fields
and the kinds of jobs is optional, and what is not chosen does not matter.

`tests/digest_words_examples.json` and `tests/digest_wishes_examples.json` keep these rules and
those of the interface alike (`frontend/src/utils/wantedWords.ts`, `wantedNumbers.ts`).
"""

from __future__ import annotations

import datetime
from collections.abc import Callable, Hashable
from typing import Annotated, Final, Self

from pydantic import BaseModel, BeforeValidator, Field, StrictBool, model_validator

from src.api.entered_values import entered_value
from src.utils.countries import COUNTRY_HINT, country_name, find_country
from src.utils.digest_person import Person
from src.utils.entry_checks import check_line, check_month, check_whole_number
from src.utils.found_jobs import MAX_NAME_CHARS
from src.utils.job_levels import CHOSEN_LEVELS, ChosenLevel
from src.utils.job_terms import (
    CONTRACT_KINDS,
    CURRENCIES,
    HOURS,
    PAY_PERIODS,
    WORKPLACES,
    ContractKind,
    Hours,
    Months,
    PayPeriod,
    Workplace,
)
from src.utils.job_wishes import Wanted, WantedPay, WantedPlace
from src.utils.latex_formatting import nfkd_key
from src.utils.places import region_names

MAX_WORDS: Final = 30
MAX_WORD_CHARS: Final = 60
MAX_COUNTRIES: Final = 50
MAX_REGIONS: Final = 100
MAX_FIELDS: Final = 100
MAX_PAY: Final = 100_000_000
MAX_DURATION: Final = 60
MAX_EXPERIENCE: Final = 40

LEVEL_HINT = "Choose the kinds of jobs from the list."
FIELD_HINT = "Choose the fields from the list."
NO_LEVEL = "Choose at least one kind of job."
NO_FIELD = "Choose at least one field, or add a word that a title can have."
WORD_HINT = "Enter words with letters or numbers."
ONE_WORD_HINT = "Enter each word or expression on its own, without commas or semicolons."
REGION_HINT = "Choose the regions from the list of their country."
CHOICE_HINT = "Choose one of the values in the list."
START_HINT = "Choose the first and the last month from the calendar."
START_ORDER = "The last month comes before the first one: change one of them."
DURATION_ORDER = "The longest duration is shorter than the shortest one: change one of them."
PAY_HINT = "Enter the pay as a whole number."

# How many days ago a job can be posted at most.
AGES: Final = (1, 3, 7, 14, 30, 60)


def list_of[T: Hashable](read: Callable[[object], T], most: int, what: str) -> BeforeValidator:
    """A list of at most `most` values, each of them checked, and each of them once."""

    def validate(raw: object) -> list[T]:
        with entered_value():
            if not isinstance(raw, list):
                raise ValueError(f"Enter the {what} as a list.")  # noqa: TRY004
            values = list(dict.fromkeys(map(read, raw)))
            if len(values) > most:
                raise ValueError(f"Use at most {most} {what}.")
            return values

    return BeforeValidator(validate)


def _one_of(values: tuple[str, ...], hint: str = CHOICE_HINT) -> Callable[[object], str]:
    def read(raw: object) -> str:
        if raw not in values:
            raise ValueError(hint)
        return str(raw)

    return read


def _word(raw: object) -> str:
    word = check_line(raw, MAX_WORD_CHARS)
    if not any(map(str.isalnum, word)):
        raise ValueError(WORD_HINT)
    if "," in word or ";" in word:
        raise ValueError(ONE_WORD_HINT)
    return word


def _words(raw: object) -> list[str]:
    """The words or names that somebody entered, none of them twice."""
    with entered_value():
        if not isinstance(raw, list):
            raise ValueError("Enter the words as a list.")  # noqa: TRY004
        if len(raw) > MAX_WORDS:
            raise ValueError(f"Use at most {MAX_WORDS} words or expressions.")
        words: dict[str, str] = {}
        for word in map(_word, raw):
            if words.setdefault(nfkd_key(word), word) is not word:
                raise ValueError(f"“{word}” is there twice: remove one of them.")
        return list(words.values())


def _country(raw: object) -> str:
    with entered_value():
        if not isinstance(raw, str) or find_country(raw) is None:
            raise ValueError(COUNTRY_HINT)
        return country_name(raw)


def _region(raw: object) -> str:
    if not isinstance(raw, str) or not 0 < len(raw) <= MAX_NAME_CHARS:
        raise ValueError(REGION_HINT)
    return raw


def _field(raw: object) -> str:
    if not isinstance(raw, str) or not 0 < len(raw) <= MAX_NAME_CHARS:
        raise ValueError(FIELD_HINT)
    return raw


def _age(raw: object) -> int:
    with entered_value():
        if isinstance(raw, bool) or raw not in AGES:
            raise ValueError(CHOICE_HINT)
        return int(str(raw))


def _month(raw: object) -> str:
    with entered_value():
        if not isinstance(raw, str):
            raise ValueError(START_HINT)  # noqa: TRY004
        return check_month(raw, START_HINT)


def _number(least: int, most: int) -> BeforeValidator:
    def validate(raw: object) -> int:
        with entered_value():
            return check_whole_number(raw, least, most)

    return BeforeValidator(validate)


class WishedPlace(BaseModel):
    """A country, with some of its regions, or as a whole."""

    country: Annotated[str, BeforeValidator(_country)]
    regions: Annotated[list[str], list_of(_region, MAX_REGIONS, "regions")] = Field(
        default_factory=list
    )

    @model_validator(mode="after")
    def _are_its_regions(self) -> Self:
        with entered_value():
            if self.regions and not set(self.regions) <= set(region_names(self.country)):
                raise ValueError(REGION_HINT)
        return self


class WishedPay(BaseModel):
    """The least that a job has to pay, before taxes."""

    amount: Annotated[int, _number(1, MAX_PAY)]
    currency: Annotated[str, BeforeValidator(_one_of(CURRENCIES))]
    per: Annotated[PayPeriod, BeforeValidator(_one_of(PAY_PERIODS))]


class WishedStart(BaseModel):
    """The months in which a job can start, such as 2027-03. "" is no limit."""

    first: Annotated[str, BeforeValidator(_month)] = ""
    last: Annotated[str, BeforeValidator(_month)] = ""

    @model_validator(mode="after")
    def _are_in_order(self) -> Self:
        with entered_value():
            if self.last and self.last < self.first:
                raise ValueError(START_ORDER)
        return self


class WishedDuration(BaseModel):
    """How many months a job can last."""

    least: Annotated[int, _number(1, MAX_DURATION)] = 1
    most: Annotated[int, _number(1, MAX_DURATION)] = MAX_DURATION

    @model_validator(mode="after")
    def _are_in_order(self) -> Self:
        with entered_value():
            if self.most < self.least:
                raise ValueError(DURATION_ORDER)
        return self


def _places(raw: object) -> object:
    with entered_value():
        if not isinstance(raw, list):
            raise ValueError("Enter the countries as a list.")  # noqa: TRY004
        if len(raw) > MAX_COUNTRIES:
            raise ValueError(f"Use at most {MAX_COUNTRIES} countries.")
    return raw


_Words = Annotated[list[str], BeforeValidator(_words)]


_Levels = Annotated[
    list[ChosenLevel],
    list_of(_one_of(CHOSEN_LEVELS, LEVEL_HINT), len(CHOSEN_LEVELS), "kinds of jobs"),
]


class DigestSettings(BaseModel):
    """What somebody looks for. `None` follows the Career Database, or does not matter."""

    fields: Annotated[list[str], list_of(_field, MAX_FIELDS, "fields")] | None = None
    levels: _Levels | None = None
    # None is everywhere.
    places: Annotated[list[WishedPlace], BeforeValidator(_places)] = Field(default_factory=list)
    # None is all of them.
    workplaces: Annotated[list[Workplace], list_of(_one_of(WORKPLACES), 3, "values")] = Field(
        default_factory=list
    )
    posted_within: Annotated[int, BeforeValidator(_age)] | None = None
    # A title with one of the first fits, and one with one of the others does not.
    also: _Words = Field(default_factory=list)
    never: _Words = Field(default_factory=list)
    # The names of companies whose jobs are never shown.
    not_at: _Words = Field(default_factory=list)
    contracts: Annotated[list[ContractKind], list_of(_one_of(CONTRACT_KINDS), 4, "values")] = Field(
        default_factory=list
    )
    hours: Annotated[list[Hours], list_of(_one_of(HOURS), 2, "values")] = Field(
        default_factory=list
    )
    pay: WishedPay | None = None
    starts: WishedStart | None = None
    lasts: WishedDuration | None = None
    experience: Annotated[int, _number(0, MAX_EXPERIENCE)] | None = None
    # Whether a job is left out that asks for a language which the person does not speak well.
    only_my_languages: StrictBool = False
    # Whether a job is left out that is only for citizens, or sponsors no visa.
    needs_permit: StrictBool = False

    @model_validator(mode="after")
    def _fits_together(self) -> Self:
        never = set(map(nfkd_key, self.never))
        countries = [place.country for place in self.places]
        with entered_value():
            if self.levels is not None and not self.levels:
                raise ValueError(NO_LEVEL)
            if self.fields is not None and not (self.fields or self.also):
                raise ValueError(NO_FIELD)
            if both := next((word for word in self.also if nfkd_key(word) in never), ""):
                raise ValueError(f"“{both}” is in both lists of words: remove it from one of them.")
            if twice := next((name for name in countries if countries.count(name) > 1), ""):
                raise ValueError(f"{twice} is there twice: remove one of them.")
        return self


class DigestRoutine(BaseModel):
    """When a look begins by itself, and how much it reads."""

    # Whether the first opening of a day looks for new jobs, once the person did it by hand.
    starts_by_itself: StrictBool = True
    # Whether a look reads every list that is on, or those that can have a job for the person.
    reads_all: StrictBool = False


def settings_now(person: Person, stored: DigestSettings) -> DigestSettings:
    """The settings without the fields of focus areas that are no longer there."""
    if stored.fields is None:
        return stored
    fields = person.fields_now(stored.fields)
    is_lost = not fields and not stored.also
    return stored.model_copy(update={"fields": None if is_lost else fields})


def wanted_by(person: Person, settings: DigestSettings, today: datetime.date) -> Wanted:
    """What somebody looks for on a day, with what the Career Database says about them."""
    age, pay, starts, lasts = (
        settings.posted_within, settings.pay, settings.starts, settings.lasts,
    )  # fmt: skip
    return person.wanted(
        person.default_fields if settings.fields is None else settings.fields,
        person.default_levels if settings.levels is None else settings.levels,
        places=tuple(WantedPlace(one.country, frozenset(one.regions)) for one in settings.places),
        also=tuple(settings.also),
        never=tuple(settings.never),
        not_at=tuple(settings.not_at),
        workplaces=frozenset(settings.workplaces),
        posted_since=(today - datetime.timedelta(days=age)).isoformat() if age else "",
        contracts=frozenset(settings.contracts),
        hours=frozenset(settings.hours),
        pay=WantedPay(pay.amount, pay.currency, pay.per) if pay else None,
        starts=(starts.first, starts.last) if starts else ("", ""),
        this_month=today.strftime("%Y-%m"),
        lasts=Months(least=lasts.least, most=lasts.most) if lasts else None,
        experience=settings.experience,
        # Without a language in the Career Database, nobody knows which ones these are.
        languages=(person.spoken or None) if settings.only_my_languages else None,
        needs_permit=settings.needs_permit,
    )
