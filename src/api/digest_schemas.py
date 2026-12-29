"""What the Job Digest answers, and what it accepts (`src/api/digest_routes.py`)."""

from __future__ import annotations

from collections.abc import Callable, Hashable
from typing import Annotated, Any, Final, Literal, Self, get_args

from pydantic import BaseModel, BeforeValidator, Field, StrictBool, model_validator

from src.api.entered_values import entered_value
from src.utils.countries import COUNTRY_HINT, country_name, find_country
from src.utils.digest_person import FieldOrigin
from src.utils.entry_checks import check_line
from src.utils.found_jobs import MAX_NAME_CHARS, Decision
from src.utils.job_levels import ChosenLevel, JobLevel
from src.utils.job_sources import SEARCH_SITES, SourceGroup
from src.utils.latex_formatting import nfkd_key
from src.utils.match_score import MatchLevel

# `tests/digest_words_examples.json` keeps these rules and those of the interface alike
# (`frontend/src/utils/wantedWords.ts`).
MAX_WORDS: Final = 30
MAX_WORD_CHARS: Final = 60
MAX_COUNTRIES: Final = 50
MAX_FIELDS: Final = 100
MAX_SWITCHED: Final = 200
MAX_SOURCE_NAME: Final = 100

LEVEL_HINT = "Choose the levels from the list."
FIELD_HINT = "Choose the fields from the list."
NO_LEVEL = "Choose at least one level."
NO_FIELD = "Choose at least one field, or add a word that a title can have."
WORD_HINT = "Enter words with letters or numbers."
ONE_WORD_HINT = "Enter each word or expression on its own, without commas or semicolons."
SITE_HINT = "Choose the site from the list."
SOURCES_HINT = "Choose the lists again, and try again."
ADDRESS_HINT = "Enter the whole address of the list, such as https://example.com/jobs."

SourceStatus = Literal["never", "read", "partly", "refused", "failed", "gone"]
LookStateName = Literal["never", "running", "unfinished", "finished"]


def _list_of[T: Hashable](read: Callable[[object], T], most: int, what: str) -> BeforeValidator:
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


def _word(raw: object) -> str:
    word = check_line(raw, MAX_WORD_CHARS)
    if not any(map(str.isalnum, word)):
        raise ValueError(WORD_HINT)
    if "," in word or ";" in word:
        raise ValueError(ONE_WORD_HINT)
    return word


def _words(raw: object) -> list[str]:
    """The words of a title that somebody entered, none of them twice."""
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
    if not isinstance(raw, str) or find_country(raw) is None:
        raise ValueError(COUNTRY_HINT)
    return country_name(raw)


def _level(raw: object) -> str:
    if raw not in get_args(ChosenLevel):
        raise ValueError(LEVEL_HINT)
    return str(raw)


def _field(raw: object) -> str:
    if not isinstance(raw, str) or not 0 < len(raw) <= MAX_NAME_CHARS:
        raise ValueError(FIELD_HINT)
    return raw


def _line(most: int, needed: str = "") -> BeforeValidator:
    """One line of text, which cannot be empty when `needed` says what to enter."""

    def validate(raw: object) -> str:
        with entered_value():
            line = check_line(raw, most)
            if needed and not line:
                raise ValueError(needed)
            return line

    return BeforeValidator(validate)


_Words = Annotated[list[str], BeforeValidator(_words)]


class DigestSettings(BaseModel):
    """What somebody looks for. `None` follows the Career Database."""

    # Whether the first opening of a day looks for new jobs, once the person did it by hand.
    starts_by_itself: StrictBool = True
    fields: Annotated[list[str], _list_of(_field, MAX_FIELDS, "fields")] | None = None
    levels: Annotated[list[ChosenLevel], _list_of(_level, 4, "levels")] | None = None
    # None is everywhere.
    countries: Annotated[list[str], _list_of(_country, MAX_COUNTRIES, "countries")] = Field(
        default_factory=list
    )
    # A title with one of the first fits, and one with one of the others does not.
    also: _Words = Field(default_factory=list)
    never: _Words = Field(default_factory=list)

    @model_validator(mode="after")
    def _fits_together(self) -> Self:
        never = set(map(nfkd_key, self.never))
        with entered_value():
            if self.levels is not None and not self.levels:
                raise ValueError(NO_LEVEL)
            if self.fields is not None and not (self.fields or self.also):
                raise ValueError(NO_FIELD)
            if both := next((word for word in self.also if nfkd_key(word) in never), ""):
                raise ValueError(f"“{both}” is in both lists of words: remove it from one of them.")
        return self


def _source_keys(raw: object) -> list[str]:
    with entered_value():
        if not isinstance(raw, list) or not 0 < len(raw) <= MAX_SWITCHED:
            raise ValueError(SOURCES_HINT)
        if not all(isinstance(key, str) and key for key in raw):
            raise ValueError(SOURCES_HINT)
        return list(dict.fromkeys(raw))


class SourcesSwitch(BaseModel):
    """Whether some lists are read, all of them in one change."""

    keys: Annotated[list[str], BeforeValidator(_source_keys)]
    is_on: StrictBool


class NewSource(BaseModel):
    """A list of jobs that somebody adds."""

    url: Annotated[str, _line(2_000, ADDRESS_HINT)]
    name: Annotated[str, _line(MAX_SOURCE_NAME)] = ""


class LookRequest(BaseModel):
    """Whether the last look goes on, or another one begins."""

    goes_on: StrictBool = False


def _site(raw: object) -> str:
    with entered_value():
        if raw not in ("", *SEARCH_SITES):
            raise ValueError(SITE_HINT)
        return str(raw)


class CopiedPage(BaseModel):
    """A page that somebody copied in the browser. It is read, and never stored."""

    html: str = ""
    text: str = ""
    # The site that it is from, as the prepared searches call it; "" for another one.
    source: Annotated[str, BeforeValidator(_site)] = ""


class DecisionRequest(BaseModel):
    """What the person thinks of a job."""

    decision: Decision


class ApplicationRequest(BaseModel):
    """What the list of a job does not say about it, for its application."""

    company: Annotated[str, _line(MAX_NAME_CHARS)] = ""
    country: Annotated[str, _line(MAX_NAME_CHARS)] = ""


class DigestField(BaseModel):
    """A field of work that can be chosen, and whether it comes from a focus area."""

    model_config = {"populate_by_name": True}

    key: str
    name: str
    origin: FieldOrigin = Field(serialization_alias="from")


class DigestDefaults(BaseModel):
    """What `None` means in the settings now."""

    fields: list[str]
    levels: list[ChosenLevel]


class LeftOutJob(BaseModel):
    """A job of the right level that was left out, and why."""

    title: str
    url: str
    why: Literal["field", "word", "country"]


class DigestSource(BaseModel):
    """Where jobs are looked for, and what the last look found there."""

    key: str
    name: str
    url: str
    group: SourceGroup
    is_on: bool
    read_at: str | None = None
    status: SourceStatus = "never"
    message: str = ""
    total: int = 0
    read: int = 0
    fitting: int = 0
    left_out: list[LeftOutJob] = Field(default_factory=list)


class DigestSearch(BaseModel):
    """A search that somebody opens at a site which lets no program read its list."""

    site: str
    # The name of the field, and the English name of the country or nothing.
    field: str
    country: str
    url: str


class JobFit(BaseModel):
    """How well a job fits."""

    score: int
    level: MatchLevel


class FoundJobSchema(BaseModel):
    """A job in the list."""

    id: str
    title: str
    company: str
    places: list[str]
    countries: list[str]
    workplace: str
    contract: str
    level: JobLevel
    fields: list[str]
    url: str
    posted_at: str | None
    first_seen_at: str
    is_new: bool
    is_closed: bool
    decision: Decision
    application_id: str | None
    # By their names.
    sources: list[str]
    has_text: bool
    fit: JobFit
    # What can rule the person out, always visible.
    notes: list[str]


class JobFitPart(BaseModel):
    """One part of the number, as it can be worked out again."""

    name: Literal["field", "skills"]
    percent: int | None
    share: int
    met: list[str]
    missing: list[str]
    reason: str


class FoundJobDetails(FoundJobSchema):
    """A job with its text and the reasons for its number."""

    text: str
    fit_parts: list[JobFitPart]


class LookState(BaseModel):
    """Where the last look for new jobs stands."""

    state: LookStateName
    last_at: str | None = None
    is_due: bool = False
    left_today: int
    new_jobs: int = 0
    read_jobs: int = 0
    # Pages that the next look opens, because one look opens only so many.
    waiting_pages: int = 0


class Digest(BaseModel):
    """Everything that the view shows."""

    settings: DigestSettings
    defaults: DigestDefaults
    fields: list[DigestField]
    sources: list[DigestSource]
    searches: list[DigestSearch]
    jobs: list[FoundJobSchema]
    look: LookState


class CopiedPageResult(BaseModel):
    """What a copied page had."""

    digest: Digest
    read: int
    added: int
    known: int
    left_out: int


class LookProgress(BaseModel):
    """How far a look is."""

    done: int
    total: int
    source: str
    read_jobs: int
    fitting: int
    new_jobs: int


def as_answer(model: BaseModel) -> dict[str, Any]:
    """A model as the interface reads it, for an event of a run."""
    return model.model_dump(mode="json", by_alias=True)
