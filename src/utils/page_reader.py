"""
Reads the page of the public internet that somebody asked for, such as a job posting or the
jobs that a company offers. How a site is asked, and what it does not learn, is in
`site_answers.py`.

No link of a page is followed, with three exceptions: the next part of a list of jobs at the
same site, the list there to which a page about working somewhere leads ("See all openings"), and
the one job system where the page of an employer says that its jobs are. A job system is asked
for them instead of the page, or after it, as the page itself does in a browser
(`job_systems.py`). Whatever the person did not ask for by its address is only read when its
site allows programs to do so (`site_rules.py`).
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from urllib.parse import SplitResult, urlsplit

import httpx

from src.utils.attached_files import MAX_EXTRACTED_CHARS, read_pdf_text
from src.utils.entry_checks import check_line, check_text
from src.utils.job_lists import ListedJob, list_text, that_fit
from src.utils.job_sites import UUID, is_job_page, names_no_employer, site_of
from src.utils.job_systems import Question, data_beside, question_for, question_instead
from src.utils.page_content import (
    ListPart,
    PageContent,
    read_data,
    read_html,
    sentences_of,
)
from src.utils.site_answers import (
    BROWSER_ONLY,
    DATA,
    GONE,
    HTML_TYPES,
    LOGIN,
    NO_LINK,
    NO_PAGE,
    PAGE,
    PASTE,
    PDF_TYPES,
    Answer,
    FindAddresses,
    Network,
    UnreadablePageError,
    ask_site,
)
from src.utils.site_rules import may_ask

# As much of a page as of an attached file: a whole posting with what surrounds it.
MAX_PAGE_CHARS = MAX_EXTRACTED_CHARS
MAX_TITLE_CHARS = 200
MAX_LINK_CHARS = 2_000
# For all of it. A site that says nothing is given up earlier.
MAX_SECONDS = 25.0
# For a list of jobs with all its parts. What was read by then is used.
MAX_LIST_SECONDS = 45.0
MAX_LIST_PARTS = 60
# From a page about working somewhere to the list of its jobs, and from there to a job system.
MOST_STEPS = 2

# What a job system answers that says more than its page, which shows nothing: that the job is
# gone, or that it wants a pause.
_NOT_THERE = frozenset({404, 410})
_SAID_BY_SYSTEM = _NOT_THERE | {429}

TOO_LONG = "This link is too long to be opened: paste the text of the page instead."
NO_EMPLOYER = (
    "This is the address of a job system, and the name of the company is missing: copy the whole "
    "link of the job, or of the company's list of jobs."
)
NO_TEXT = f"The app finds no text on this page: open it in your browser, and {PASTE}."
NO_PDF_TEXT = f"The app finds no text in this PDF: open it in your browser, and {PASTE}."
NO_JOBS = (
    "This list has no open job at the moment: check the filters of the link, or try again "
    "another day."
)


@dataclass(frozen=True)
class ListLimits:
    """How much of a list of jobs is read."""

    # What a model can read of it; `None` when no model does.
    chars: int | None = MAX_PAGE_CHARS
    seconds: float = MAX_LIST_SECONDS
    parts: int = MAX_LIST_PARTS


FOR_A_MODEL = ListLimits()


@dataclass(frozen=True)
class ReadJobs:
    """The jobs of a list that were read."""

    listed: tuple[ListedJob, ...]
    # How many the site has, when it says so.
    total: int
    # Whether these are all of them, as far as the site says.
    is_whole: bool
    # Whether the link has filters that were not used.
    is_unfiltered: bool = False


@dataclass(frozen=True)
class ReadPage:
    """What a page says."""

    # As it was asked for, whatever it led to.
    url: str
    title: str
    text: str
    # Whether the page goes on after `text`.
    is_cut: bool = False
    # Where the text is from, when that is not the page asked for but the one that it is about.
    read_at: str = ""
    # Set for a list of jobs, which is the first part of `text` then.
    jobs: ReadJobs | None = None
    # Whether this is a page about something else, as far as its text tells.
    has_no_posting: bool = False


def _read_answer(answer: Answer, first: ListPart | None = None) -> PageContent:
    """
    What a page or a PDF says, or why there is nothing to use. `first` is the first part of the
    list that goes on there.
    """
    if answer.content.startswith(b"%PDF-") or answer.kind == "application/pdf":
        try:
            return PageContent("", read_pdf_text(answer.content))
        except ValueError as exc:
            raise UnreadablePageError(NO_PDF_TEXT) from exc
    if b"\0" in answer.content[:1_024] or answer.kind in PDF_TYPES:
        raise UnreadablePageError(NO_PAGE)
    if answer.kind not in HTML_TYPES:
        return PageContent("", answer.text)
    page = read_html(answer.text, answer.url, first)
    if page.problem == LOGIN:
        raise UnreadablePageError(LOGIN)
    return page


def _is_gone(asked: SplitResult, led_to: SplitResult) -> bool:
    """
    Whether a job system has no such job or employer any more, because it shows its list of
    jobs or its own site instead. An employer can also have its own page for a job there.
    """
    if site_of(asked) != site_of(led_to):
        return False
    was_job, was_known = is_job_page(asked), question_for(asked.geturl())
    is_known = is_job_page(led_to) if was_job else question_for(led_to.geturl())
    return bool(was_job or was_known) and not is_known


class _JobSystems:
    """The job systems that are asked about one page, and why they had nothing to use."""

    def __init__(self, reading: _Reading) -> None:
        self._reading = reading
        self._problems: list[UnreadablePageError] = []

    def told(self, asked: Question | None, url: str) -> PageContent | None:
        """What a system says about the page at `url`, when there is a question for it."""
        try:
            if asked and may_ask(asked.asked_at, self._reading.ask):
                return self._reading.answer_to(asked, url)
        except UnreadablePageError as exc:
            self._problems.append(exc)
        return None

    def told_instead(self, url: str) -> PageContent | None:
        """What the system says whose own page at `url` led to nothing, or somewhere else."""
        asked = question_instead(url)
        content = self.told(asked, url)
        # The site of the employer shows something else in place of a job that is gone.
        if asked and self._problems and self._problems[-1].status in _NOT_THERE:
            raise self._problems[-1]
        return content

    @property
    def known_problem(self) -> UnreadablePageError | None:
        """That there is no such job, or that a system asks for a pause, if one said so."""
        return next((p for p in self._problems if p.status in _SAID_BY_SYSTEM), None)


@dataclass(frozen=True)
class _Reading:
    """One link that is read: since when, and how sites are reached."""

    started: float
    network: Network
    limits: ListLimits

    def ask(self, address: str, wanted: str = PAGE) -> Answer:
        """What is at an address, while there is time for it."""
        return ask_site(address, self.started + MAX_SECONDS, self.network, wanted=wanted)

    def answer_to(self, asked: Question, url: str) -> PageContent | None:
        """What a job system says about the page at `url`; None when that is nothing to use."""
        ends_at = self.started + (self.limits.seconds if asked.start else MAX_SECONDS)
        answer = ask_site(asked.asked_at, ends_at, self.network, wanted=DATA, sends=asked.sent)
        return read_data(answer.text, url, asked)

    def _led_to(self, page: PageContent, place: str, steps: int) -> PageContent | None:
        """
        What is at the `place` where a page says that its jobs are: all of them, or the one that
        the page is about. None when there is nothing to use, or programs are not allowed.
        """
        try:
            if not may_ask(place, self.ask):
                return None
            found = self.content_at(place, steps)
        except UnreadablePageError:
            return None
        read_at = found.read_at or place
        if not found.listed:
            return replace(found, read_at=read_at) if is_job_page(urlsplit(place)) else None
        # A site with the jobs of many employers can name the job system of one of them.
        shown = {job.title for job in page.listed.jobs} if page.listed else set()
        titles = {job.title for job in found.listed.jobs}
        if not titles or (shown and not shown & titles):
            return None
        return replace(found, title=page.title, text=sentences_of(page.text), read_at=read_at)

    def _elsewhere(self, page: PageContent, url: str, steps: int) -> PageContent | None:
        """
        The jobs that a page leaves to the job system of its employer, unless that is what led
        from `url` to it, or to another page of its site, which can leave them to a system, too.
        """
        board, jobs = page.elsewhere.board, page.elsewhere.jobs
        is_new = steps and board and urlsplit(board).netloc != urlsplit(url).netloc
        content = self._led_to(page, board, 0) if is_new else None
        if not content and jobs and steps > 1:
            content = self._led_to(page, jobs, steps - 1)
        return content

    def content_at(self, url: str, steps: int = MOST_STEPS) -> PageContent:
        """
        What the page at `url` is about. Its job system is asked first when the address is that
        of one, and after the page when only the page says which one it is, or when the system
        leads to a site of the employer. From a page that somebody asked for, the app goes
        `steps` pages further at most to find its jobs.
        """
        systems = _JobSystems(self)
        if content := systems.told(question_for(url), url):
            return content
        try:
            answer = self.ask(url)
        except UnreadablePageError:
            if content := systems.told_instead(url):
                return content
            raise
        here, there = urlsplit(url), urlsplit(answer.url)
        if _is_gone(here, there):
            raise UnreadablePageError(GONE)
        if site_of(here) != site_of(there) and (content := systems.told_instead(url)):
            return content
        page = _read_answer(answer)
        # A short address can lead to that of a job system.
        moved = question_for(answer.url) if answer.url != url else None
        content = systems.told(moved or page.elsewhere.asks, answer.url)
        content = content or self._elsewhere(page, url, steps)
        return content or self._shown_by(page, answer.url, systems)

    @staticmethod
    def _shown_by(page: PageContent, url: str, systems: _JobSystems) -> PageContent:
        """The page at `url` itself, or the data beside it when it shows nothing."""
        if not page.needs_browser:
            return page
        # What was said about the job counts, and not whether there is data beside its page.
        known = systems.known_problem
        if content := systems.told(data_beside(url), url):
            return content
        raise known or UnreadablePageError(BROWSER_ONLY)

    def next_part(self, following: str | Question, first: ListPart, url: str) -> ListPart | None:
        """The part of the list at `url` that comes after others."""
        if isinstance(following, Question):
            content = self.answer_to(following, url)
            return content.listed if content else None
        part = ask_site(following, self.started + self.limits.seconds, self.network)
        return _read_answer(part, first).listed

    def all_jobs(self, first: ListPart, url: str) -> ReadJobs:
        """The jobs of the list at `url` that begins with `first`."""
        return _all_jobs(first, lambda after: self.next_part(after, first, url), self.limits)


def _by_page(part: ListPart | None) -> dict[str, ListedJob]:
    """The jobs of a list by their pages, because a site shows some in several parts."""
    return {job.url or str(job): job for job in part.jobs} if part else {}


def _all_jobs(
    first: ListPart, read_part: Callable[[str | Question], ListPart | None], limits: ListLimits
) -> ReadJobs:
    """
    The jobs of a list with those of its next parts, until there are no more or the text is
    full. A part that cannot be read ends it, and what was read until then is used.
    """
    jobs, is_new = _by_page(first), True
    others = iter(first.others)
    following, seen = first.following or next(others, None), set[str | Question]()
    while following and following not in seen and len(seen) < limits.parts:
        if limits.chars and len(list_text(tuple(jobs.values()))) > limits.chars:
            break
        seen.add(following)
        try:
            part = read_part(following)
        except UnreadablePageError:
            break
        known, was_new = len(jobs), is_new
        jobs |= _by_page(part)
        is_new = len(jobs) > known
        # A site can show the same part under two numbers, and count on after the last one.
        following = part.following if part and (is_new or was_new) else None
        following = following or next(others, None)
    listed = tuple(jobs.values())
    if limits.chars:
        listed = tuple(that_fit(listed, limits.chars))
    # Without a word of the site, their number is known at the end of the list.
    total = max(first.said, len(jobs) if following is None else 0)
    is_whole = following is None and len(listed) == total and not first.goes_on
    known = total if total > len(listed) else 0
    return ReadJobs(listed, known, is_whole, first.is_unfiltered)


# Some sites show a job on a page of its own, or next to the list that it was found in. The rest
# of such an address tells the site where and by whom it was found.
_JOBS_IN_LISTS = (
    (
        re.compile(
            r"(?:[\w-]+\.)*linkedin\.com/(?:comm/)?jobs/"
            r"(?:view/(?:[^/?]*-)?(?P<number>\d+)/?(?:\?|$)"
            r"|[^?]*\?(?:.*&)?currentJobId=(?P<selected>\d+)(?:&|$))"
        ),
        "https://www.linkedin.com/jobs/view/{}/",
    ),
    (
        re.compile(
            rf"jobs\.workable\.com/search\?(?:.*&)?selectedJobId=(?P<selected>{UUID})(?:&|$)"
        ),
        "https://jobs.workable.com/view/{}",
    ),
)


def _page_meant(url: httpx.URL) -> httpx.URL:
    """The page of the job that a link shows next to a list; any other address stays as it is."""
    here = f"{url.host}{url.raw_path.decode('ascii')}"
    for form, page in _JOBS_IN_LISTS:
        if found := form.match(here):
            return httpx.URL(page.format(next(filter(None, found.groups()))))
    return url


def _checked(link: str) -> httpx.URL:
    """The address that a link means, when it is that of a page that can be asked for."""
    if len(link) > MAX_LINK_CHARS:
        raise UnreadablePageError(TOO_LONG)
    if re.search(r"\s", link):
        raise UnreadablePageError(NO_LINK)
    try:
        asked = httpx.URL(link)
    except httpx.InvalidURL as exc:
        raise UnreadablePageError(NO_LINK) from exc
    if names_no_employer(urlsplit(str(asked))):
        raise UnreadablePageError(NO_EMPLOYER)
    return asked


def read_list(link: str, network: Network, limits: ListLimits) -> ReadJobs | None:
    """All jobs that the page at `link` lists, for a program; None when it lists none."""
    url = str(_page_meant(_checked(link)))
    reading = _Reading(time.monotonic(), network, limits)
    content = reading.content_at(url)
    if not (first := content.listed):
        return None
    return reading.all_jobs(first, content.read_at or url)


def read_page(
    link: str,
    *,
    find: FindAddresses | None = None,
    transport: httpx.BaseTransport | None = None,
    before: Callable[[str], None] | None = None,
) -> ReadPage:
    """
    The page at `link`, or an `UnreadablePageError` that says why not. It ends when nobody waits
    for it any more (`run_for_page`). `before` is called with the name of each site that is asked.
    """
    asked = _checked(link)
    url = _page_meant(asked)
    reading = _Reading(time.monotonic(), Network(find, transport, before), FOR_A_MODEL)
    content = reading.content_at(str(url))
    jobs, text = None, content.text
    if first := content.listed:
        if not first.jobs:
            raise UnreadablePageError(NO_JOBS)
        jobs = reading.all_jobs(first, content.read_at or str(url))
        text = f"{list_text(jobs.listed)}\n\n{text}"
    is_other = url.path.strip("/") != asked.path.strip("/")
    # Without characters that the database cannot store.
    text = check_text(text, len(text)).strip()
    if not text:
        raise UnreadablePageError(NO_TEXT)
    return ReadPage(
        url=link,
        title=check_line(content.title, len(content.title))[:MAX_TITLE_CHARS].strip(),
        text=text[:MAX_PAGE_CHARS].strip(),
        # A list says itself how much of it is there.
        is_cut=len(text) > MAX_PAGE_CHARS and jobs is None,
        read_at=content.read_at or (str(url) if is_other else ""),
        jobs=jobs,
        has_no_posting=jobs is None and not content.is_posting,
    )
