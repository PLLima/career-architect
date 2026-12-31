"""What the Job Digest answers, and what it accepts (`src/api/digest_routes.py`)."""

from __future__ import annotations

from typing import Annotated, Any, Final, Literal

from pydantic import BaseModel, BeforeValidator, Field, StrictBool

from src.api.digest_wishes import DigestSettings
from src.api.entered_values import entered_value
from src.api.fit_view import JobFit, JobFitPart
from src.api.posting_view import SortedPart
from src.utils.digest_person import FieldOrigin
from src.utils.entry_checks import check_line
from src.utils.found_jobs import MAX_NAME_CHARS, Decision
from src.utils.job_levels import ChosenLevel, JobLevel
from src.utils.job_terms import ContractKind, Hours, Months, Pay, Workplace
from src.utils.job_wishes import LeftOutReason, OpenPoint
from src.utils.open_yourself import CLOSED_SITES, SearchSite

# All of them can be switched at once.
MAX_SWITCHED: Final = 5_000
MAX_SOURCE_NAME: Final = 100

_SITE_KEYS: Final = frozenset(["", *(site.key for site in CLOSED_SITES)])
SITE_HINT = "Choose the site from the list."
SOURCES_HINT = "Choose the lists again, and try again."
ADDRESS_HINT = "Enter the whole address of the list, such as https://example.com/jobs."

SourceStatus = Literal["never", "read", "partly", "refused", "failed", "gone"]
LookStateName = Literal["never", "running", "unfinished", "finished"]
LookPhase = Literal["lists", "texts"]


def _line(most: int, needed: str = "") -> BeforeValidator:
    """One line of text, which cannot be empty when `needed` says what to enter."""

    def validate(raw: object) -> str:
        with entered_value():
            line = check_line(raw, most)
            if needed and not line:
                raise ValueError(needed)
            return line

    return BeforeValidator(validate)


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


class AskedList(BaseModel):
    """The address of a list that somebody thinks of adding."""

    url: Annotated[str, _line(2_000, ADDRESS_HINT)]


class LookRequest(BaseModel):
    """Whether the last look goes on, or another one begins."""

    goes_on: StrictBool = False


def _site(raw: object) -> str:
    with entered_value():
        if not isinstance(raw, str) or raw not in _SITE_KEYS:
            raise ValueError(SITE_HINT)
        return raw


class CopiedPage(BaseModel):
    """A page that somebody copied in the browser. It is read, and never stored."""

    html: str = ""
    text: str = ""
    # The key of the site that it is from, one of those with prepared searches; "" for another one.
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
    # The group of fields that it is in, or nothing for one of the person's own.
    chapter: str
    origin: FieldOrigin = Field(serialization_alias="from")


class DigestDefaults(BaseModel):
    """What `None` means in the settings now."""

    fields: list[str]
    levels: list[ChosenLevel]


class RegionsOfCountry(BaseModel):
    """What can be chosen inside a country."""

    country: str
    regions: list[str]


class LeftOutJob(BaseModel):
    """A job of the right level that was left out, and why."""

    title: str
    url: str
    why: LeftOutReason


class Sector(BaseModel):
    """A chapter of the lists."""

    key: str
    name: str


class DigestSource(BaseModel):
    """Where jobs are looked for, and what the last look found there."""

    key: str
    name: str
    url: str
    sector: str
    # The names of the countries and the fields in which it had jobs, those with the most first.
    countries: list[str]
    is_everywhere: bool
    fields: list[str]
    is_on: bool
    # Whether the next look reads it, because it can have a job for the person.
    is_wanted: bool
    # What the site asks to be named with.
    credit: str = ""
    read_at: str | None = None
    status: SourceStatus = "never"
    # Whether only its newest jobs are read, because there are too many.
    is_newest: bool = False
    message: str = ""
    total: int = 0
    read: int = 0
    fitting: int = 0
    left_out: list[LeftOutJob] = Field(default_factory=list)


class DigestSources(BaseModel):
    """All lists, with the chapters in the order in which they are shown."""

    sectors: list[Sector]
    sources: list[DigestSource]


class ListCheck(BaseModel):
    """What was found at the address of a list."""

    url: str
    # What the app would call it.
    name: str
    total: int
    read: int
    is_whole: bool
    is_newest: bool
    # Whether the list says what its jobs are about, so that no page has to be opened.
    has_texts: bool
    fitting: int
    titles: list[str]
    message: str


class DigestSearches(BaseModel):
    """The sites that a person opens, with searches for what they look for, by their chapters."""

    sectors: list[Sector]
    sites: list[SearchSite]


class JobPlace(BaseModel):
    """A country in which a job is, and the region of it, or nothing."""

    country: str
    region: str


class FoundJobSchema(BaseModel):
    """A job in the list."""

    id: str
    # As the list says them.
    title: str
    company: str
    # As people write them: without what is shown next to the title, and "" where the list has
    # something else in the place of a company. Branches and spellings have one group.
    shown_title: str
    shown_company: str
    company_group: str
    places: list[str]
    countries: list[str]
    # Those countries with their regions, as far as they are known.
    where: list[JobPlace]
    # As the site of the employer writes them.
    workplace: str
    contract: str
    # What the list and the text say about the terms, or nothing.
    works: Workplace | None
    contracts: list[ContractKind]
    hours: list[Hours]
    pay: Pay | None
    # A month such as `2027-03`, or `now`.
    starts: str
    lasts: Months | None
    experience: int | None
    # What somebody asked for, and the job does not say.
    open: list[OpenPoint]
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


class FoundJobDetails(FoundJobSchema):
    """A job with its text and the reasons for its number."""

    text: str
    # The text in the parts of the standard form; empty when it does not show them.
    form: list[SortedPart]
    fit_parts: list[JobFitPart]
    # What the sites that it was found on ask to be named with.
    credits: list[str]


class HiddenJobs(BaseModel):
    """How many of the found jobs a detail of the wishes hides."""

    why: LeftOutReason
    count: int


class LookState(BaseModel):
    """Where the last look for new jobs stands."""

    state: LookStateName
    last_at: str | None = None
    is_due: bool = False
    # Whether no field of work is known yet, so that a look could find nothing.
    needs_wish: bool = False
    starts_by_itself: bool
    reads_all: bool
    # How many lists the next look reads, of how many that are on.
    lists: int
    lists_on: int
    # Those that could not be read, or only in part.
    problems: int = 0
    read_jobs: int = 0
    # Pages that the next look opens, because one look opens only so many.
    waiting_pages: int = 0


class Digest(BaseModel):
    """Everything that the view shows."""

    settings: DigestSettings
    defaults: DigestDefaults
    fields: list[DigestField]
    jobs: list[FoundJobSchema]
    # The most first. They are there again as soon as that wish changes.
    hidden: list[HiddenJobs]
    # Jobs that fit, but for which there was no room.
    not_kept: int
    look: LookState


class CopiedPageResult(BaseModel):
    """What a copied page had."""

    digest: Digest
    read: int
    added: int
    known: int
    left_out: int


class LookProgress(BaseModel):
    """How far a look is: first it reads the lists, and then what new jobs are about."""

    phase: LookPhase = "lists"
    done: int
    total: int
    source: str
    read_jobs: int
    new_jobs: int


def as_answer(model: BaseModel) -> dict[str, Any]:
    """A model as the interface reads it, for an event of a run."""
    return model.model_dump(mode="json", by_alias=True)
