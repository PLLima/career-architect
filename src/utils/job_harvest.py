"""
Reads whole lists of open jobs, however long they are, to look through them without a model.

Many job systems give the list of an employer to any program that asks for it, with what each
job is, and often its text (`job_boards.py`). Any other list is read as a page that somebody
asked for is (`page_reader.py`), without the limit that the answer of a model has.

Nobody clicked on these addresses one by one, so a site is asked slowly, one thing at a time,
and only for what it allows programs to ask for.
"""

from __future__ import annotations

import re
import threading
import time
from collections.abc import Callable, Iterable, Mapping
from dataclasses import replace
from typing import Final
from urllib.parse import urlsplit

from src.utils.career_sites import career_site
from src.utils.company_names import is_count
from src.utils.entry_checks import check_text
from src.utils.job_boards import Ask, board_at, data_in
from src.utils.job_lists import ListedJob
from src.utils.job_places import countries_of, is_remote
from src.utils.job_sites import site_of
from src.utils.job_terms import starts_in
from src.utils.latex_formatting import nfkd_key
from src.utils.many_employers import job_site
from src.utils.narrowed_lists import ANYTHING, Sought
from src.utils.open_jobs import MAX_TEXT_CHARS, Harvest, OpenJob, tidied
from src.utils.page_reader import ListLimits, ReadPage, read_list, read_page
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
from src.utils.site_rules import may_ask, pause_asked, rules_address

_ANSWER_SECONDS: Final = 60.0
_MAX_LIST_BYTES: Final = 40_000_000
_LIST_PATIENCE: Final = 30.0
# For one list with all its parts.
MAX_SOURCE_SECONDS: Final = 180.0
_MAX_PARTS: Final = 400
_WHOLE_LIST: Final = ListLimits(chars=None, seconds=MAX_SOURCE_SECONDS, parts=_MAX_PARTS)
# Career sites that are read as pages, and have more jobs than a look has time for. The first two
# show the newest ones first. Eightfold wants a rest between any two questions.
_NEWEST_FIRST: Final = frozenset({"oracle", "eightfold"})
_FIRST_PAGES: Final = {
    "oracle": ListLimits(chars=None, seconds=60.0, parts=3),
    "eightfold": ListLimits(chars=None, seconds=60.0, parts=9),
    "pages": ListLimits(chars=None, seconds=60.0, parts=20),
}
_EIGHTFOLD_PAUSE: Final = 4.0

NOT_ALLOWED = (
    "This site does not allow programs to read its list: open it in your browser, and copy the "
    "page instead."
)
NOT_A_LIST = "The app finds no list of jobs at this address: check it in your browser."


# -- Pauses ---------------------------------------------------------------------------------------

# Job systems, each of which has one site for all its employers, or one for each of them.
_PAUSES: Final = (
    (re.compile(r"(?:.*\.)?(greenhouse\.io|ashbyhq\.com)"), 0.3),
    (
        re.compile(
            r"(?:.*\.)?(teamtailor\.com|recruitee\.com|personio\.(?:de|com)|breezy\.hr|gupy\.io"
            r"|zhiye\.com|bamboohr\.com|softgarden\.io|applytojob\.com|pinpointhq\.com"
            r"|workable\.com|rippling\.com)"
        ),
        0.5,
    ),
    (re.compile(r"(?:.*\.)?(myworkdayjobs\.com|myworkdaysite\.com)"), 2.0),
)
_PAUSE: Final = 1.0
# A site that wants a longer one between any two questions is asked this slowly.
_LONGEST_PAUSE: Final = 10.0


class Pace:
    """
    Asks each site for one thing after the other, with a pause in between, whichever thread asks.
    The lists of a job system count as one site, whatever they are called.
    """

    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        wait: Callable[[float], object] = time.sleep,
    ) -> None:
        self._clock, self._wait = clock, wait
        self._lock = threading.Lock()
        self._next_at: dict[str, float] = {}
        # What a site asks for in its rules.
        self._asked: dict[str, float] = {}

    @staticmethod
    def site_of(host: str) -> tuple[str, float]:
        """The name under which a site waits, and for how long."""
        named = ((form.fullmatch(host), pause) for form, pause in _PAUSES)
        return next(((found[1], pause) for found, pause in named if found), (host, _PAUSE))

    def slow_down(self, host: str, seconds: float) -> None:
        """Keep the pause that the rules of a site ask for."""
        with self._lock:
            self._asked[self.site_of(host)[0]] = min(seconds, _LONGEST_PAUSE)

    def before(self, host: str) -> None:
        """Wait until it is the turn of the next request to a site."""
        site, pause = self.site_of(host)
        with self._lock:
            now = self._clock()
            turn = max(now, self._next_at.get(site, now))
            self._next_at[site] = turn + max(pause, self._asked.get(site, 0.0))
        if turn > now:
            self._wait(turn - now)
        raise_if_stopped()


# -- Reading --------------------------------------------------------------------------------------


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
        is_named_here = site in _COMPANY_AND_PLACE and len(parts) == 2
        if is_named_here and not starts_in(parts[1]):
            there = parts[1:]
        places += there
        # "121 offres" is about the company, and not its name.
        rest = [part for part in parts if part not in there and not is_count(part)]
        if (there or is_named_here) and rest and not company:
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


def jobs_on(listed: Iterable[ListedJob]) -> tuple[OpenJob, ...]:
    """The jobs that a page lists."""
    return tidied(map(_from_page, listed))


# What some sites write behind the title of every job.
_LABEL = re.compile(
    r"\s+(?:job details?|job description|detalles? del (?:puesto|empleo)|detalhes da vaga"
    r"|d[ée]tails? (?:du poste|de l[’']offre)|stellendetails?|jobdetails?)$",
    re.IGNORECASE,
)


def _titled(job: OpenJob, title: str) -> OpenJob:
    """
    A job with the title of its page, when that has the words of the address that the title was
    guessed from. Sites write their own name behind it.
    """
    shown = re.split(r"\s[|–—]\s|\s-\s(?=[^-]*$)", title)[0].strip(" -–—|")
    shown = _LABEL.sub("", shown)
    words, said = (set(re.findall(r"\w{3,}", nfkd_key(text))) for text in (job.title, shown))
    if not job.is_title_guessed or not said or len(words & said) * 2 < len(said):
        return job
    return replace(job, title=shown, is_title_guessed=False)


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


def _text_on(page: ReadPage) -> str:
    """What the page of a job says about it; empty when it is about something else."""
    text = "" if page.jobs or page.has_no_posting else page.text
    return check_text(text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)


class JobReader:
    """
    Reads lists and jobs for one look. It asks every site slowly, only for what the site allows,
    and not again once it asked for a pause. Several threads can use it at the same time.
    """

    def __init__(self, network: Network | None = None, pace: Pace | None = None) -> None:
        self._pace = pace or Pace()
        self._network = replace(network or Network(), before=self._before, may_go=self._may_go)
        self._for_lists = replace(
            self._network, max_bytes=_MAX_LIST_BYTES, patience=_LIST_PATIENCE
        )
        self._lock = threading.Lock()
        self._rules: dict[str, Answer | UnreadablePageError] = {}
        self._pausing: set[str] = set()

    def _before(self, host: str) -> None:
        if host in self._pausing:
            raise UnreadablePageError(TOO_OFTEN, 429)
        self._pace.before(host)

    def _may_go(self, address: str) -> None:
        """A site that another one leads to has rules of its own."""
        if urlsplit(address).path != "/robots.txt":
            self._check(address)

    def _ask(
        self,
        address: str,
        wanted: str,
        sends: str = "",
        headers: Iterable[tuple[str, str]] = (),
    ) -> Answer:
        ends_at = time.monotonic() + _ANSWER_SECONDS
        try:
            return ask_site(
                address, ends_at, self._for_lists, wanted=wanted, sends=sends, headers=headers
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
                if pause := pause_asked(known.text):
                    self._pace.slow_down(str(urlsplit(address).hostname), pause)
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

    def read_list(self, url: str, system: str = "", sought: Sought = ANYTHING) -> Harvest:
        """
        All jobs of the list at `url`, or an `UnreadablePageError` that says why not. With the
        `system` of a career site, only the newest ones of what is sought there.
        """
        site = career_site(system, url, sought) or job_site(system, url, sought)
        if board := site or board_at(url):
            return self._read_board(board)
        if system == "eightfold":
            self._pace.slow_down(str(urlsplit(url).hostname), _EIGHTFOLD_PAUSE)
        self._check(url)
        listed = read_list(url, self._network, _FIRST_PAGES.get(system, _WHOLE_LIST))
        if listed is None:
            raise UnreadablePageError(NOT_A_LIST)
        jobs = jobs_on(listed.listed)
        # A job that is there twice is no problem, but one that cannot be stored is.
        is_whole = listed.is_whole and len(jobs) == len({one.url for one in listed.listed})
        is_newest = system in _NEWEST_FIRST and not is_whole
        return Harvest(jobs, max(listed.total, len(jobs)), is_whole, is_newest)

    def _read_board(self, ask: Ask) -> Harvest:
        """All jobs that a job system has of an employer, part by part."""
        ends_at = time.monotonic() + MAX_SOURCE_SECONDS
        found: list[OpenJob] = []
        total, is_newest, then = 0, False, ask
        for _ in range(_MAX_PARTS):
            try:
                self._check(then.address)
                asked = then.read(
                    self._ask(then.address, then.wanted, then.sends, then.headers)
                )
                if asked is None:
                    raise UnreadablePageError(NOT_A_LIST)
            except UnreadablePageError:
                if found:
                    # What is there is not lost because of a later part.
                    break
                raise
            found += asked.jobs
            total, is_newest = max(total, asked.total), is_newest or asked.is_cut
            if asked.then is None:
                jobs = tidied(found)
                count = max(total, len(jobs)) if is_newest else len(jobs)
                return Harvest(jobs, count, is_whole=not is_newest, is_newest=is_newest)
            then = asked.then
            if time.monotonic() > ends_at:
                break
        jobs = tidied(found)
        return Harvest(jobs, max(total, len(jobs)), is_whole=False)

    def read_text(self, job: OpenJob) -> str:
        """What a job is about, from its list or else from its page; empty for nothing to use."""
        if job.text:
            return job.text
        if not job.text_at:
            return _text_on(self._page_of(job))
        self._check(job.text_at)
        said = data_in(self._ask(job.text_at, DATA))
        text = prose_of(said.get("content")) if isinstance(said, Mapping) else ""
        return check_text(text[:MAX_TEXT_CHARS], MAX_TEXT_CHARS)

    def _page_of(self, job: OpenJob) -> ReadPage:
        self._check(job.url)
        network = self._network
        return read_page(
            job.url, find=network.find, transport=network.transport, before=network.before
        )

    def read_job(self, job: OpenJob) -> OpenJob:
        """A job with its text, and with what its page says that its list did not."""
        if job.text or job.text_at:
            return replace(job, text=self.read_text(job))
        page = self._page_of(job)
        return completed(_titled(job, page.title), _text_on(page))
