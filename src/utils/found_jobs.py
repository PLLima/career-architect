"""
The jobs that the Job Digest keeps, and how it knows one of them again.

The same job stands on several lists, at several addresses, and once for each of its places. It
is the same when it has the same number at the same job system, or the same address; else when
its company, title and country are the same; else when the company says the same about it under
the same title somewhere else. The job that was found first stays, and gets the other places.
"""

from __future__ import annotations

import datetime
import hashlib
import re
from collections.abc import Collection, Iterable, Iterator
from typing import Annotated, Any, Final, Literal, Self
from urllib.parse import parse_qsl, urlencode, urlsplit

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from src.utils.company_names import company_key, is_company, tidy_company
from src.utils.entry_checks import check_line, check_text
from src.utils.job_places import countries_of, is_remote
from src.utils.job_sites import UUID, is_job_page, site_of
from src.utils.job_text import FIT_VERSION, TextFacts, read_facts
from src.utils.job_titles import without_genders
from src.utils.job_wishes import SeenJob
from src.utils.latex_formatting import nfkd_key
from src.utils.open_jobs import MAX_TEXT_CHARS, OpenJob

# As much of a name as an application holds.
MAX_NAME_CHARS: Final = 200
MAX_LINE_CHARS: Final = 300
MAX_URL_CHARS: Final = 2_000
_MAX_PLACES: Final = 40
_MAX_SAME: Final = 60
# A shorter text is that of a page which does not show the job.
_MIN_TEXT_CHARS: Final = 400

Decision = Literal["none", "saved", "dismissed"]


def in_utc(moment: datetime.datetime) -> datetime.datetime:
    """A stored moment, which the database returns in UTC without saying so."""
    return moment if moment.tzinfo else moment.replace(tzinfo=datetime.UTC)


Moment = Annotated[datetime.datetime, AfterValidator(in_utc)]


class Stored(BaseModel):
    """
    What the Job Digest stores: with the names of the database, and checked when it is read. It
    never changes; `model_copy` makes another one.
    """

    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, frozen=True, extra="ignore"
    )

    def stored(self) -> dict[str, Any]:
        """The fields as the database holds them. What is not known is left out."""
        return self.model_dump(by_alias=True, exclude_none=True)


class FoundJob(Stored):
    """A job that was found, with what its list and its page say about it."""

    # Given by the database when it is stored.
    id: Any = Field(default=None, alias="_id")
    # One text for one job, whatever its address looks like.
    identity: str
    title: str
    # Set as long as the title is only what the address of the job says.
    is_title_guessed: Literal[True] | None = None
    url: str
    company: str = ""
    places: tuple[str, ...] = ()
    # The English names of those that are known. They follow from the places.
    countries: tuple[str, ...] = ()
    workplace: str = ""
    contract: str = ""
    department: str = ""
    # Days, such as 2026-12-29.
    posted_at: str = ""
    valid_through: str = ""
    # The keys of the sources, and the names of the sites of copied pages.
    sources: tuple[str, ...] = ()
    # The addresses of the lists that show it now. Once none does, it is closed.
    lists: tuple[str, ...] = ()
    # The other identities of the same job.
    same_as: tuple[str, ...] = ()
    text: str = ""
    # Changes with the text, which is not always read with the rest.
    text_hash: str = ""
    # What the text says, stored with it, because to read a text takes long.
    facts: TextFacts | None = None
    # How often its page was opened by a look, and when that was the last time.
    page_tries: int = 0
    page_read_at: Moment | None = None
    first_seen_at: Moment
    last_seen_at: Moment
    closed_at: Moment | None = None
    decision: Decision = "none"
    application_id: Any = None

    def is_closed(self, today: str) -> bool:
        """Whether nobody can apply any more, as far as the app knows."""
        return self.closed_at is not None or bool(self.valid_through and self.valid_through < today)

    def as_seen(self, says: TextFacts | None = None) -> SeenJob:
        """What is judged about it, with what its text says when that is needed."""
        return SeenJob(
            title=self.title,
            contract=self.contract,
            department=self.department,
            company=self.company,
            places=self.places,
            workplace=self.workplace,
            posted_at=self.posted_at,
            seen_at=self.first_seen_at.date().isoformat(),
            says=says,
        )

    def with_text(self, text: str) -> Self:
        """The same job with what its page says."""
        return self.model_copy(
            update={"text": text, "text_hash": hash_of_text(text), "facts": None}
        )

    @property
    def is_text_read(self) -> bool:
        """Whether what its text says is known, and still what the app would find in it."""
        return self.facts is not None and self.facts.version == FIT_VERSION

    def with_facts(self) -> Self:
        """The same job with what its text says, read once and again by a newer app."""
        if self.is_text_read or not self.text:
            return self
        return self.model_copy(update={"facts": read_facts(self.text)})


def hash_of_text(text: str) -> str:
    """Changes with what a text says, and not with its spaces and capitals; "" without one."""
    plain = " ".join(text.split()).casefold()
    return hashlib.sha256(plain.encode()).hexdigest() if plain else ""


# -- Identity -------------------------------------------------------------------------------------

# How the pages of employers name a job of their job system, and how two sites name the job that
# they show next to a list.
_NUMBER_ANYWHERE: Final = {"gh_jid": "greenhouse.io", "ashby_jid": "ashbyhq.com"}
_NUMBER_THERE: Final = {
    ("indeed.com", "jk"),
    ("indeed.com", "vjk"),
    ("linkedin.com", "currentJobId"),
}
_LINKEDIN_JOB = re.compile(r"/(?:comm/)?jobs/view/(?:[^/]*-)?(\d+)/?")
_LONG_NUMBER = re.compile(rf"{UUID}|(?<![\w-])\d{{5,}}(?!\w)", re.IGNORECASE)
# These say where somebody found the address.
_ABOUT_THE_VISIT = re.compile(
    r"utm_\w+|gh_src|lever-\w+|ref|refid|referr?er|src|source|trk\w*|tracking\w*|fbclid|gclid|from",
    re.IGNORECASE,
)
_MAX_IDENTITY: Final = 400


def identity_of(url: str) -> str:
    """The number of a job at its job system, or else its address without what differs."""
    address = urlsplit(url)
    site, query = site_of(address), parse_qsl(address.query)
    for key, value in query:
        system = site if (site, key) in _NUMBER_THERE else _NUMBER_ANYWHERE.get(key)
        if system and re.fullmatch(r"[\w-]{4,64}", value):
            return f"{system} {value.lower()}"
    found = _LINKEDIN_JOB.fullmatch(address.path) if site == "linkedin.com" else None
    if found:
        return f"{site} {found[1]}"
    if is_job_page(address) and (number := _LONG_NUMBER.search(address.path)):
        return f"{site} {number[0].lower()}"
    kept = urlencode([(key, value) for key, value in query if not _ABOUT_THE_VISIT.fullmatch(key)])
    host = (address.hostname or "").removeprefix("www.")
    whole = f"{host}{address.path.rstrip('/')}{'?' if kept else ''}{kept}"
    return hash_of_text(whole) if len(whole) > _MAX_IDENTITY else whole


# "Engineer, AI" and "Engineer, ML" are two jobs, although both are codes of countries.
_SHORT_PLACES: Final = frozenset({"uk", "us", "usa", "uae", "nyc"})


def _is_place(part: str) -> bool:
    name = part.strip().casefold()
    is_name = len(name) > 3 or name in _SHORT_PLACES
    return is_name and bool(countries_of([part]) or is_remote([part]))


def _plain_title(title: str) -> str:
    """The words of a title without its places: "Quant Intern - London" is "quant intern"."""
    parts = re.split(r"\s[-–—|]\s|[(),/]", without_genders(title))
    words = " ".join(part for part in parts if part.strip() and not _is_place(part))
    return " ".join(re.findall(r"[\w+#]+", nfkd_key(words or title)))


def _signs_of(job: FoundJob) -> Iterator[tuple[str, ...]]:
    """What says that a job is this one, the surest sign first."""
    for identity in (job.identity, *job.same_as):
        yield ("identity", identity)
    company = " ".join(company_key(tidy_company(job.company)))
    if not company:
        return
    title = _plain_title(job.title)
    yield ("name", company, title, *sorted(job.countries))
    # A page that fails says the same about every job of a site, so the title counts, too.
    if len(job.text) >= _MIN_TEXT_CHARS:
        yield ("text", company, title, job.text_hash)


class KnownJobs:
    """The jobs that are kept already, by everything that says that one is the same."""

    def __init__(self, jobs: Iterable[FoundJob] = ()) -> None:
        self._jobs: dict[str, FoundJob] = {}
        self._signs: dict[tuple[str, ...], str] = {}
        for job in sorted(jobs, key=lambda job: job.first_seen_at):
            self.put(job)

    def __iter__(self) -> Iterator[FoundJob]:
        return iter(tuple(self._jobs.values()))

    def at(self, identity: str) -> FoundJob | None:
        """The job of this identity."""
        return self._jobs.get(identity)

    def find(self, job: FoundJob, *, but: str = "") -> FoundJob | None:
        """The first job that was found of those that are the same, except for one identity."""
        for sign in _signs_of(job):
            found = self._signs.get(sign)
            if found and found != but and found in self._jobs:
                return self._jobs[found]
        return None

    def put(self, job: FoundJob) -> None:
        """Keep a job, in place of what was known about it."""
        self._jobs[job.identity] = job
        for sign in _signs_of(job):
            self._signs.setdefault(sign, job.identity)

    def forget(self, job: FoundJob) -> None:
        """This one became a part of another one."""
        self._jobs.pop(job.identity, None)
        for sign in _signs_of(job):
            if self._signs.get(sign) == job.identity:
                del self._signs[sign]


# -- What a list says -----------------------------------------------------------------------------


def _line(text: str, most: int = MAX_LINE_CHARS) -> str:
    """A text of a site as one line that can be stored."""
    return check_line(text[:most], most)


def _day(text: str) -> str:
    try:
        return datetime.date.fromisoformat(text).isoformat()
    except ValueError:
        return ""


def _different(values: Iterable[str], most: int) -> tuple[str, ...]:
    return tuple(dict.fromkeys(filter(None, values)))[:most]


def found_job(
    job: OpenJob, *, source: str, lists: Iterable[str] = (), now: datetime.datetime
) -> FoundJob | None:
    """A job of a list as it is kept, or `None` for one that nobody could open."""
    title, url = _line(job.title, MAX_NAME_CHARS), check_line(job.url, len(job.url))
    if not title or len(url) > MAX_URL_CHARS or not re.match(r"https?://[^\s/]", url):
        return None
    try:
        identity = identity_of(url)
    except ValueError:
        # An address that no program can take apart.
        return None
    places = _different(map(_line, job.places), _MAX_PLACES)
    text = check_text(job.text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)
    return FoundJob(
        identity=identity,
        title=title,
        is_title_guessed=True if job.is_title_guessed else None,
        url=url,
        company=_line(job.company, MAX_NAME_CHARS) if is_company(job.company) else "",
        places=places,
        countries=countries_of(places),
        workplace=_line(job.workplace),
        contract=_line(job.contract),
        department=_line(job.department),
        posted_at=_day(job.posted_at),
        valid_through=_day(job.closes_at),
        sources=(source,),
        lists=tuple(lists),
        text=text,
        text_hash=hash_of_text(text),
        first_seen_at=now,
        last_seen_at=now,
    )


# What a list or a page can say anew about a job that is known.
_SAID: Final = (
    "title", "url", "company", "workplace", "contract", "department", "posted_at",
    "valid_through",
)  # fmt: skip


def seen_again(known: FoundJob, seen: FoundJob) -> FoundJob:
    """
    A known job with what is said about it now. Another page of the same job adds its places and
    never changes the rest, which would go back and forth between the two.
    """
    is_same_page = known.identity == seen.identity
    older, newer = (known, seen) if is_same_page else (seen, known)
    said = {name: getattr(newer, name) or getattr(older, name) for name in _SAID}
    # What the page says is better than what its address does, whichever was read last.
    titled = older if newer.is_title_guessed and not older.is_title_guessed else newer
    is_only_page = is_same_page and not known.same_as
    places = seen.places if is_only_page and seen.places else (*known.places, *seen.places)
    places = _different(places, _MAX_PLACES)
    others = {*seen.same_as, seen.identity} - {known.identity, *known.same_as}
    texts = (seen, known) if is_same_page and seen.text_hash else (known, seen)
    text = next((job for job in texts if job.text_hash), known)
    if known.text_hash == seen.text_hash:
        # Only spaces or capitals changed, if anything.
        text = known
    return known.model_copy(
        update={
            **said,
            "title": titled.title,
            "is_title_guessed": titled.is_title_guessed,
            "places": places,
            "countries": countries_of(places),
            "sources": _different((*known.sources, *seen.sources), _MAX_SAME),
            "lists": _different((*known.lists, *seen.lists), _MAX_SAME),
            "same_as": _different((*known.same_as, *sorted(others)), _MAX_SAME),
            "text": text.text,
            "text_hash": text.text_hash,
            "facts": text.facts,
            "last_seen_at": seen.last_seen_at,
            "closed_at": None,
        }
    )


def with_page(job: FoundJob, page: OpenJob) -> FoundJob:
    """A job with the text of its page, and with what is said there that no list said."""
    places = job.places or _different(map(_line, page.places), _MAX_PLACES)
    is_better = bool(job.is_title_guessed and not page.is_title_guessed)
    title = _line(page.title, MAX_NAME_CHARS) if is_better else ""
    return job.with_text(check_text(page.text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)).model_copy(
        update={
            "title": title or job.title,
            "is_title_guessed": None if title else job.is_title_guessed,
            "company": (
                job.company if is_company(job.company) else _line(page.company, MAX_NAME_CHARS)
            ),
            "places": places,
            "countries": countries_of(places),
            "contract": job.contract or _line(page.contract),
        }
    )


def without_lists(job: FoundJob, gone: Collection[str], now: datetime.datetime) -> FoundJob:
    """A job that some lists do not show any more, which closes it when no other one does."""
    left = tuple(url for url in job.lists if url not in gone)
    closed_at = job.closed_at if left else job.closed_at or now
    return job.model_copy(update={"lists": left, "closed_at": closed_at})
