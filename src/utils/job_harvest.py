"""
Reads whole lists of open jobs, however long they are, to look through them without a model.

Greenhouse, Lever and Ashby give the list of an employer to any program that asks for it, with
what each job is, and often its text. Any other list is read as a page that somebody asked for
is (`page_reader.py`), without the limit that the answer of a model has.

Nobody clicked on these addresses one by one, so a site is asked slowly, one thing at a time,
and only for what it allows programs to ask for.
"""

from __future__ import annotations

import json
import re
import threading
import time
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, replace
from typing import Any, Final
from urllib.parse import quote, unquote, urlsplit

from src.utils.entry_checks import check_line, check_text
from src.utils.job_lists import ListedJob
from src.utils.job_places import countries_of, is_remote
from src.utils.job_sites import site_of
from src.utils.page_reader import ListLimits, read_list, read_page
from src.utils.page_values import prose_of
from src.utils.running_work import raise_if_stopped
from src.utils.site_answers import (
    DATA,
    TOO_OFTEN,
    Answer,
    Network,
    UnreadablePageError,
    ask_site,
)
from src.utils.site_rules import may_ask, rules_address

MAX_TEXT_CHARS: Final = 30_000
MAX_LINE_CHARS: Final = 300
_ANSWER_SECONDS: Final = 60.0
# For one list with all its parts.
MAX_SOURCE_SECONDS: Final = 180.0
_WHOLE_LIST: Final = ListLimits(chars=None, seconds=MAX_SOURCE_SECONDS, parts=400)

NOT_ALLOWED = (
    "This site does not allow programs to read its list: open it in your browser, and copy the "
    "page instead."
)
NOT_A_LIST = "The app finds no list of jobs at this address: check it in your browser."


@dataclass(frozen=True)
class OpenJob:  # pylint: disable=too-many-instance-attributes
    """A job as a list shows it. What the list does not say stays empty."""

    title: str
    url: str
    company: str = ""
    places: tuple[str, ...] = ()
    workplace: str = ""
    # Every word of the employer on the kind of contract and for whom the job is.
    contract: str = ""
    department: str = ""
    # Both as `YYYY-MM-DD`.
    posted_at: str = ""
    closes_at: str = ""
    text: str = ""
    # Where the text is, when the list does not have it and the page is not the best place.
    text_at: str = ""


@dataclass(frozen=True)
class Harvest:
    """The jobs of a list."""

    jobs: tuple[OpenJob, ...]
    # How many the site says that there are.
    total: int
    # Whether these are all of them, so that a job that is not among them is gone.
    is_whole: bool


# -- Pauses ---------------------------------------------------------------------------------------

_PAUSES: Final = (
    (re.compile(r"(?:.*\.)?(?:greenhouse\.io|ashbyhq\.com)"), 0.3),
    (re.compile(r"(?:.*\.)?(?:myworkdayjobs|myworkdaysite)\.com"), 2.0),
)
_PAUSE: Final = 1.0


class Pace:
    """
    Asks each site for one thing at a time, with a pause in between, whichever thread asks. A
    site that wants a longer pause is not asked again.
    """

    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        wait: Callable[[float], object] = time.sleep,
    ) -> None:
        self._clock, self._wait = clock, wait
        self._lock = threading.Lock()
        self._next_at: dict[str, float] = {}

    def before(self, host: str) -> None:
        """Wait until it is the turn of the next request to a site."""
        pause = next((pause for form, pause in _PAUSES if form.fullmatch(host)), _PAUSE)
        with self._lock:
            now = self._clock()
            turn = max(now, self._next_at.get(host, now))
            self._next_at[host] = turn + pause
        if turn > now:
            self._wait(turn - now)
        raise_if_stopped()


# -- The interfaces of job systems ----------------------------------------------------------------


def _said(value: Any) -> str:
    """A name in the data of a site, on one line; empty when it is something else."""
    return " ".join(value.split())[:MAX_LINE_CHARS] if isinstance(value, str) else ""


def _names(value: Any) -> Iterable[str]:
    """The names in a part that is a name or a list of them."""
    return filter(None, map(_said, value if isinstance(value, list) else [value]))


def _day(value: Any) -> str:
    """The day of a moment, which is written as a text or as milliseconds since 1970."""
    if isinstance(value, int) and not isinstance(value, bool) and value > 0:
        return time.strftime("%Y-%m-%d", time.gmtime(min(value, 32_503_680_000_000) / 1_000))
    found = re.match(r"\d{4}-\d{2}-\d{2}", _said(value))
    return found[0] if found else ""


def _entries(data: Any, name: str = "") -> list[Mapping[str, Any]] | None:
    """The jobs in an answer; None when it is not the list of a job system."""
    held = (data.get(name) if isinstance(data, Mapping) else None) if name else data
    if not isinstance(held, list):
        return None
    return [entry for entry in held if isinstance(entry, Mapping)]


def _part(entry: Mapping[str, Any], name: str) -> Mapping[str, Any]:
    held = entry.get(name)
    return held if isinstance(held, Mapping) else {}


# Employers keep what their own site shows in fields that each of them calls differently. The
# title of an internship often says nothing about it, and only one of these does.
_CONTRACT_NAME = re.compile(
    r"type|categor|section|level|experience|career|candidate|commitment|contract|specialt",
    re.IGNORECASE,
)
_FIELD_NAME = re.compile(
    r"department|discipline|division|job category|\barea\b|crossfilter", re.IGNORECASE
)
_PLACE_NAME = re.compile(r"(?:posting|primary) location", re.IGNORECASE)
_OTHER_NAME = re.compile(r"location type|time type|pay|date|recruitment|manager", re.IGNORECASE)


def _greenhouse(data: Any, asked_at: str) -> list[OpenJob] | None:
    entries = _entries(data, "jobs")
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        known: dict[re.Pattern[str], list[str]] = {}
        for extra in _entries(entry.get("metadata")) or []:
            name = _said(extra.get("name"))
            form = next(
                (f for f in (_PLACE_NAME, _FIELD_NAME, _CONTRACT_NAME) if f.search(name)), None
            )
            if form and not _OTHER_NAME.search(name):
                known.setdefault(form, []).extend(_names(extra.get("value")))
        jobs.append(
            OpenJob(
                title=_said(entry.get("title")),
                url=_said(entry.get("absolute_url")),
                company=_said(entry.get("company_name")),
                places=(*_names(_part(entry, "location").get("name")), *known.get(_PLACE_NAME, ())),
                contract=" | ".join(known.get(_CONTRACT_NAME, ())),
                department=" | ".join(known.get(_FIELD_NAME, ())),
                posted_at=_day(entry.get("first_published") or entry.get("updated_at")),
                closes_at=_day(entry.get("application_deadline")),
                text_at=f"{asked_at}/{entry['id']}" if isinstance(entry.get("id"), int) else "",
            )
        )
    return jobs


def _lever(data: Any, _asked_at: str) -> list[OpenJob] | None:
    entries = _entries(data)
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        said = _part(entry, "categories")
        lists = _entries(entry.get("lists")) or []
        texts = (
            entry.get("descriptionPlain"),
            *(f"{_said(part.get('text'))}\n{prose_of(part.get('content'))}" for part in lists),
            entry.get("additionalPlain"),
        )
        jobs.append(
            OpenJob(
                title=_said(entry.get("text")),
                url=_said(entry.get("hostedUrl")),
                places=tuple(_names(said.get("allLocations") or said.get("location"))),
                workplace=_said(entry.get("workplaceType")),
                contract=_said(said.get("commitment")),
                department=" | ".join((*_names(said.get("department")), *_names(said.get("team")))),
                posted_at=_day(entry.get("createdAt")),
                text="\n\n".join(text for text in texts if isinstance(text, str) and text.strip()),
            )
        )
    return jobs


def _ashby(data: Any, _asked_at: str) -> list[OpenJob] | None:
    entries = _entries(data, "jobs")
    if entries is None:
        return None
    jobs = []
    for entry in entries:
        if entry.get("isListed") is False:
            # Its employer gives the address of this one to some people only.
            continue
        others = _entries(entry.get("secondaryLocations")) or []
        country = _part(_part(entry, "address"), "postalAddress").get("addressCountry")
        first = ", ".join(dict.fromkeys((*_names(entry.get("location")), *_names(country))))
        jobs.append(
            OpenJob(
                title=_said(entry.get("title")),
                url=_said(entry.get("jobUrl")),
                places=tuple(filter(None, [first, *(_said(o.get("location")) for o in others)])),
                workplace="Remote" if entry.get("isRemote") else _said(entry.get("workplaceType")),
                contract=_said(entry.get("employmentType")),
                department=" | ".join(
                    dict.fromkeys((*_names(entry.get("department")), *_names(entry.get("team"))))
                ),
                posted_at=_day(entry.get("publishedAt")),
                text=text if isinstance(text := entry.get("descriptionPlain"), str) else "",
            )
        )
    return jobs


type _ReadAnswer = Callable[[Any, str], list[OpenJob] | None]
_BOARDS: Final[tuple[tuple[re.Pattern[str], str, _ReadAnswer], ...]] = (
    (
        re.compile(
            r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io/(?P<name>(?!embed$)[\w-]+)", re.IGNORECASE
        ),
        "https://boards-api.greenhouse.io/v1/boards/{name}/jobs",
        _greenhouse,
    ),
    (
        re.compile(r"jobs\.lever\.co/(?P<name>[\w.-]+)", re.IGNORECASE),
        "https://api.lever.co/v0/postings/{name}?mode=json",
        _lever,
    ),
    (
        re.compile(r"jobs\.eu\.lever\.co/(?P<name>[\w.-]+)", re.IGNORECASE),
        "https://api.eu.lever.co/v0/postings/{name}?mode=json",
        _lever,
    ),
    (
        re.compile(r"jobs\.ashbyhq\.com/(?P<name>[^/]+)", re.IGNORECASE),
        "https://api.ashbyhq.com/posting-api/job-board/{name}",
        _ashby,
    ),
)


def _board_at(url: str) -> tuple[str, _ReadAnswer] | None:
    """What a job system is asked for the list at `url`, and how its answer is read."""
    address = urlsplit(url)
    here = f"{address.netloc}{address.path.rstrip('/')}"
    for form, interface, read in _BOARDS:
        if found := form.fullmatch(here):
            return interface.format(name=quote(unquote(found["name"]), safe="")), read
    return None


def is_board(url: str) -> bool:
    """Whether a list belongs to one employer, whose jobs a job system gives to programs."""
    return _board_at(url) is not None


# -- Reading --------------------------------------------------------------------------------------


def _data_in(answer: Answer) -> Any:
    try:
        return json.loads(answer.text)
    except (ValueError, RecursionError) as exc:
        raise UnreadablePageError(NOT_A_LIST) from exc


# What a card says about itself, and not about the job.
_ABOUT_THE_CARD = re.compile(
    r"viewed|promoted|saved|applied|easy apply|sponsored|new|actively (?:recruiting|reviewing)\b.*"
    r"|be an early applicant|over \d+ applicants|vus?|sauvegardée?|sponsorisée?"
    r"|candidature simplifiée|nouveau",
    re.IGNORECASE,
)
_HOW_OLD = re.compile(
    r"\s*\b(?:posted |publiée? )?(?:\d+\+? (?:minute|hour|day|week|month)s? ago"
    r"|(?:il y a|há|vor) \d+ \w+)$",
    re.IGNORECASE,
)
# Some cards say the title once more, to those who listen to the page.
_SAID_TWICE = re.compile(r"(.{4,}) \1(?: with verification)?")


def _title_of(job: ListedJob) -> str:
    twice = _SAID_TWICE.fullmatch(job.title)
    return twice[1] if twice else job.title


def _details_of(job: ListedJob) -> list[str]:
    """What a card says besides the title."""
    title = _title_of(job).casefold()
    said = (_HOW_OLD.sub("", one) for one in job.details if not one.casefold().startswith(title))
    return [one for one in said if one and not _ABOUT_THE_CARD.fullmatch(one)]


# The cards of these sites have the company right below the title, and then the place.
_COMPANY_FIRST: Final = frozenset(
    {"linkedin.com", "indeed.com", "welcometothejungle.com", "workable.com"}
)


# The cards of this site say "Acme · Lyon", with every town of France and many abroad.
_COMPANY_AND_PLACE: Final = frozenset({"stage.fr"})
# With more than this next to a job, its card is the whole page that has only this one.
_MAX_OTHERS: Final = 8


def _from_page(job: ListedJob) -> OpenJob:
    """
    A job of a page that lists some. Its card says where the job is and for whom, but not which
    is which, so what is no place counts as the kind of contract.
    """
    site = site_of(urlsplit(job.url))
    company: str = ""
    places: list[str] = []
    others: list[str] = []
    details = _details_of(job)
    for detail in details:
        # "Acme · Lyon"
        parts = re.split(r"\s[·•|]\s", detail)
        there = [part for part in parts if countries_of([part]) or is_remote([part])]
        if site in _COMPANY_AND_PLACE and len(parts) == 2:
            there = parts[1:]
        places += there
        rest = [part for part in parts if part not in there]
        if there and rest and not company:
            company = rest.pop(0)
        others += rest
    is_named = bool(details) and details[0] in others
    if is_named and not company and site in _COMPANY_FIRST:
        company = others.pop(others.index(details[0]))
        if not places and others:
            places = [others.pop(0)]
    contract = " | ".join(others) if len(others) <= _MAX_OTHERS else ""
    return OpenJob(_title_of(job), job.url, company, tuple(places), contract=contract)


_FACT = re.compile(r"^(Company|Place|Contract): (.{1,300})$", re.MULTILINE)
_HEAD_CHARS: Final = 1_500


# What employers fill a field with that has to have something in it, and marks of their own.
_NO_PLACE = re.compile(r"(?:perm - )?n/?a|none|tbd|location", re.IGNORECASE)
_BLANK_PARTS = re.compile(r"\bBLANK\b[, ]*")
_NO_KIND = re.compile(
    r"n/?a|none|tbd|yes|no|true|false|\d+|(?-i:[a-z]{2})|(?!intern).*\brequisition", re.IGNORECASE
)


def _places_of(job: OpenJob) -> tuple[str, ...]:
    places = (_BLANK_PARTS.sub("", place).strip() for place in job.places)
    return tuple(dict.fromkeys(p for p in places if p and not _NO_PLACE.fullmatch(p)))


def _kinds_of(job: OpenJob) -> str:
    """What is said about the contract, each thing once, and without the employer's name."""
    kinds = (kind for kind in dict.fromkeys(job.contract.split(" | ")) if kind != job.company)
    return " | ".join(kind for kind in kinds if not _NO_KIND.fullmatch(kind))


def _tidied(jobs: Iterable[OpenJob]) -> tuple[OpenJob, ...]:
    """The jobs that can be stored: each with a title and a page, and once only."""
    kept: dict[str, OpenJob] = {}
    for job in jobs:
        title = check_line(job.title[:MAX_LINE_CHARS], MAX_LINE_CHARS)
        if title and re.match(r"https?://\S+$", job.url):
            text = check_text(job.text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)
            tidy = replace(job, title=title, text=text, places=_places_of(job))
            kept.setdefault(job.url, replace(tidy, contract=_kinds_of(job)))
    return tuple(kept.values())


def jobs_on(listed: Iterable[ListedJob]) -> tuple[OpenJob, ...]:
    """The jobs that a page lists."""
    return _tidied(map(_from_page, listed))


def completed(job: OpenJob, text: str) -> OpenJob:
    """
    A job with the text of its page, and with what is said there that its list did not say: the
    page reader writes the facts of a job above its text.
    """
    facts = dict(_FACT.findall(text[:_HEAD_CHARS]))
    return replace(
        job,
        text=text,
        company=job.company or facts.get("Company", ""),
        places=job.places or tuple(filter(None, [facts.get("Place", "")])),
        contract=job.contract or facts.get("Contract", ""),
    )


class JobReader:
    """
    Reads lists and jobs for one look. It asks every site slowly, only for what the site allows,
    and not again once it asked for a pause. Several threads can use it at the same time.
    """

    def __init__(self, network: Network | None = None, pace: Pace | None = None) -> None:
        self._pace = pace or Pace()
        self._network = replace(network or Network(), before=self._before)
        self._lock = threading.Lock()
        self._rules: dict[str, Answer | UnreadablePageError] = {}
        self._pausing: set[str] = set()

    def _before(self, host: str) -> None:
        if host in self._pausing:
            raise UnreadablePageError(TOO_OFTEN, 429)
        self._pace.before(host)

    def _ask(self, address: str, wanted: str) -> Answer:
        try:
            return ask_site(
                address, time.monotonic() + _ANSWER_SECONDS, self._network, wanted=wanted
            )
        except UnreadablePageError as exc:
            if exc.status == 429:
                self._pausing.add(str(urlsplit(address).hostname))
            raise

    def _rules_at(self, address: str, wanted: str) -> Answer:
        """The rules of a site for programs, which are asked for once in a look."""
        with self._lock:
            known = self._rules.get(address)
        if known is None:
            try:
                known = self._ask(address, wanted)
            except UnreadablePageError as exc:
                known = exc
            with self._lock:
                self._rules[address] = known
        if isinstance(known, UnreadablePageError):
            raise known
        return known

    def _check(self, address: str) -> None:
        is_allowed = may_ask(address, self._rules_at)
        if urlsplit(address).hostname in self._pausing:
            raise UnreadablePageError(TOO_OFTEN, 429)
        if not is_allowed:
            with self._lock:
                rules = self._rules.get(rules_address(address))
            # A site that cannot show its rules now, as without a connection, forbids nothing.
            unshown = rules if isinstance(rules, UnreadablePageError) else None
            raise unshown or UnreadablePageError(NOT_ALLOWED)

    def read_list(self, url: str) -> Harvest:
        """All jobs of the list at `url`, or an `UnreadablePageError` that says why not."""
        if board := _board_at(url):
            asked_at, read = board
            self._check(asked_at)
            found = read(_data_in(self._ask(asked_at, DATA)), asked_at.partition("?")[0])
            if found is None:
                raise UnreadablePageError(NOT_A_LIST)
            jobs = _tidied(found)
            return Harvest(jobs, len(jobs), is_whole=True)
        self._check(url)
        listed = read_list(url, self._network, _WHOLE_LIST)
        if listed is None:
            raise UnreadablePageError(NOT_A_LIST)
        jobs = jobs_on(listed.listed)
        is_whole = listed.is_whole and len(jobs) == len(listed.listed)
        return Harvest(jobs, max(listed.total, len(jobs)), is_whole)

    def read_text(self, job: OpenJob) -> str:
        """What a job is about, from its list or else from its page; empty for nothing to use."""
        if job.text:
            return job.text
        self._check(job.text_at or job.url)
        if job.text_at:
            said = _data_in(self._ask(job.text_at, DATA))
            text = prose_of(said.get("content")) if isinstance(said, Mapping) else ""
        else:
            network = self._network
            page = read_page(
                job.url, find=network.find, transport=network.transport, before=network.before
            )
            text = "" if page.jobs or page.has_no_posting else page.text
        return check_text(text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)

    def read_job(self, job: OpenJob) -> OpenJob:
        """A job with its text, and with what its page says that its list did not."""
        text = self.read_text(job)
        return replace(job, text=text) if job.text or job.text_at else completed(job, text)
