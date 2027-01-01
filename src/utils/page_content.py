"""
What a web page is about: one job, a list of jobs, or something else. What stands around the
job or the list, such as filters, other jobs and the questions about cookies, is left out as
far as the page tells it apart.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, replace
from urllib.parse import urlsplit

from src.utils.job_data import (
    DataJobs,
    JobPosting,
    has_no_jobs,
    jobs_in,
    posting_in,
)
from src.utils.job_lists import (
    MIN_JOBS,
    JobList,
    ListedJob,
    find_jobs,
    is_about_jobs,
    is_of_kind,
    names_a_job,
)
from src.utils.job_sites import board_on, is_job_page
from src.utils.job_systems import Question, question_on
from src.utils.list_pages import (
    count_said,
    list_elsewhere,
    next_part,
    other_parts,
    shows_more,
)
from src.utils.page_data import named_postings, postings_in
from src.utils.page_tree import Element, follow_base, read_tree, text_of
from src.utils.page_values import values_in
from src.utils.posting_signs import looks_like_posting
from src.utils.site_answers import BROWSER_ONLY, LOGIN

# A description as long as this is that of the whole job, and not its first lines.
_WHOLE_DESCRIPTION = 1_000
# A page with fewer jobs and more to read than this is about something else, such as its company.
_FEW_JOBS = 10
_MUCH_TEXT = 1_500
# A line that is a sentence, and not the name of a filter.
_SENTENCE = 80
# Data that a page shows by mistake.
_DATA_LINE = re.compile(r"\s*(?:\[\s*)?\{\s*\"[\w-]+\"\s*:")
# What a page has around its main part, such as a question about cookies, does not count when
# that part says at least this.
_MAIN_TEXT = 500
# A page that is nothing but a login, or that programs fill, has less text than the first; and
# the latter has fewer sentences than the second.
_LITTLE_TEXT = 1_000
_FEW_SENTENCES = 250
# The card of a job in a list says less than this; one that says more holds the page itself.
_CARD_CHARS = 600


@dataclass(frozen=True)
class ListPart:
    """The jobs of a page that lists them, and where the list goes on."""

    jobs: tuple[ListedJob, ...]
    # What the addresses of these jobs have in common; empty when they come from data.
    kind: tuple[str, ...] = ()
    # The address of the next part, or what a job system is asked for it.
    following: str | Question | None = None
    # The addresses of its other parts, when the first one names them all.
    others: tuple[str, ...] = ()
    # How many jobs the page says that there are; 0 when it does not say.
    said: int = 0
    # Whether there are more of them that only a browser can ask for.
    goes_on: bool = False
    # Whether the link has filters that were not used.
    is_unfiltered: bool = False


@dataclass(frozen=True)
class Elsewhere:
    """Where a job system has the same as a page, or more of it."""

    # What it can be asked for the same.
    asks: Question | None = None
    # Its page with all jobs of the employer, or with the one that the page is about.
    board: str = ""
    # The page of the same site with the list that this one only leads to.
    jobs: str = ""


@dataclass(frozen=True)
class PageContent:
    """What a page is called and says, and its jobs when it lists some."""

    title: str
    text: str
    listed: ListPart | None = None
    # Whether it looks like the posting of a job.
    is_posting: bool = True
    # Why the page does not show what it is about: `LOGIN` or `BROWSER_ONLY`.
    problem: str = ""
    elsewhere: Elsewhere = Elsewhere()
    # Where this was read, when that is another page than the one that was asked for.
    read_at: str = ""

    @property
    def needs_browser(self) -> bool:
        """Whether the page shows what it is about only once a browser has run its programs."""
        return self.problem == BROWSER_ONLY


def sentences_of(text: str) -> str:
    """The sentences of a text, without the names of filters, buttons and jobs around them."""
    lines = (line for line in text.splitlines() if len(line) >= _SENTENCE)
    return "\n\n".join(line for line in lines if not _DATA_LINE.match(line))


def _labels(text: str) -> str:
    """The lines that are no sentences, because those tell of other numbers, too."""
    return "\n".join(line for line in text.splitlines() if len(line) < _SENTENCE)


def _main_part(root: Element) -> Element:
    """The part of the page that it names as its main one, when it holds what there is to read."""
    named = [e for e in root.every() if e.tag == "main" or e.attributes.get("role") == "main"]
    is_whole = len(named) == 1 and len(text_of(named[0])) >= _MAIN_TEXT
    return named[0] if is_whole else root


def _without_other_jobs(part: Element, found: JobList | None) -> str:
    """The text of the page of a job without the similar ones that it lists."""
    cards = found.cards if found else ()
    similar = {card for card in cards if len(text_of(card)) < _CARD_CHARS}
    return text_of(part, without=similar, points=True)


def _problem_of(root: Element, text: str) -> str:
    """Why a page does not show what it is about, or nothing."""
    if len(text) >= _LITTLE_TEXT:
        return ""
    if any(e.attributes.get("type") == "password" for e in root.every("input")):
        return LOGIN
    has_programs = next(root.every("script"), None) is not None
    return BROWSER_ONLY if has_programs and len(sentences_of(text)) < _FEW_SENTENCES else ""


def _shows(text: str, posting: JobPosting) -> bool:
    """Whether the text of a page has what its data says about the job."""
    # The page can show as points what its data has as lines.
    lines = [line.removeprefix("- ") for line in sentences_of(posting.text).split("\n\n")]
    return sum(line in text for line in lines) > len(lines) / 2


def _name_of(posting: JobPosting) -> str:
    return " | ".join(filter(None, [posting.job.title, posting.company]))


def _posting_page(root: Element, url: str, title: str, posting: JobPosting) -> PageContent:
    """The page of a job that its data describes."""
    text = posting.text
    if posting.described < _WHOLE_DESCRIPTION:
        text = f"{text}\n\n{_without_other_jobs(_main_part(root), find_jobs(root, url))}".strip()
    return PageContent(title or _name_of(posting), text)


def _list_on(
    root: Element, url: str, title: str, found: JobList | None, known: DataJobs
) -> ListPart:
    """The jobs that a page shows (`found`) or keeps in its data (`known`), and what follows."""
    shown = found.jobs if found else ()
    jobs = max(shown, known.jobs, key=len)
    following = next_part(root, url)
    goes_on = following is None and shows_more(root, url)
    said = count_said(title) or count_said(_labels(text_of(root)))
    if found and jobs == shown and not (following or goes_on) and said <= len(found.cards):
        # The site counts a job once for each of its places, and shows all of them.
        said = min(said, len(jobs))
    return ListPart(
        jobs,
        kind=found.kind if found and jobs == shown else (),
        following=following,
        others=() if following else other_parts(root, url),
        said=max(said, known.total if len(known.jobs) == len(jobs) else 0),
        goes_on=goes_on,
    )


def read_html(
    html: str, url: str, first: ListPart | None = None, *, prefer_list: bool = False
) -> PageContent:
    """
    What the page at `url` is about. It is a later part of a list whose `first` part is given,
    and may hold fewer jobs than make a list, or a single one. With `prefer_list=True` (used for
    pasted search pages), an open right-hand detail pane does not hide the list beside it.
    """
    root = read_tree(html)
    follow_base(root, url)
    title = " ".join(next((e.source for e in root.every("title")), "").split())
    board = board_on(html, url) if not first and is_about_jobs(url, title) else ""
    values = tuple(values_in(root))
    postings = postings_in(values, url) or postings_in(named_postings(root), url)
    if len(postings) == 1 and not first and not prefer_list:
        return _posting_page(root, url, title, postings[0])
    part = _main_part(root)
    whole = text_of(part, points=True)
    named = None if first or prefer_list else posting_in(values, url)
    if named and not _shows(whole, named):
        return _posting_page(root, url, title, named)
    found = find_jobs(root, url, first.kind if first else ())
    page = PageContent(
        title,
        whole,
        # The contract of a job that the page only links to says nothing about the page.
        is_posting=looks_like_posting(_without_other_jobs(part, found), url),
        problem=_problem_of(root, whole),
        elsewhere=Elsewhere(question_on(root, url), board),
    )
    if page.is_posting and not is_job_page(urlsplit(board)):
        page = replace(page, elsewhere=replace(page.elsewhere, board=""))
    if found and not prefer_list and is_of_kind(url, found.kind):
        return replace(page, text=_without_other_jobs(part, found))
    known = jobs_in(values, url)
    if postings and len(postings) >= len(known.jobs) and not (prefer_list and found):
        # The standard form says more about each job, and never how many there are.
        total = known.total if len(postings) == len(known.jobs) else 0
        known = DataJobs(tuple(posting.job for posting in postings), total)
    count = max(len(known.jobs), len(found.jobs) if found else 0)
    rest = sentences_of(text_of(part, without=found.cards if found else ()))
    few_ok = count >= MIN_JOBS and (prefer_list or len(rest) <= _MUCH_TEXT)
    is_list = count >= _FEW_JOBS or few_ok
    if not (is_list or (count and (first or (found and found.is_certain)))):
        # The data of a page that shows nothing can say that there is no job.
        is_empty = page.needs_browser and not count and is_about_jobs(url, title)
        if is_empty and values and has_no_jobs(list(values)):
            return replace(page, problem="", listed=ListPart(()))
        # A job that is gone can have a link to all others, which are not what was asked for.
        leads_on = not (first or page.is_posting or names_a_job(url)) and is_about_jobs(url, title)
        there = list_elsewhere(root, url, title) if leads_on else ""
        return replace(page, elsewhere=replace(page.elsewhere, jobs=there))
    listed = _list_on(root, url, title, found, known)
    is_partial = listed.goes_on or (listed.following is None and listed.said > count)
    elsewhere = replace(page.elsewhere, board=board if is_partial else "")
    return PageContent(title, rest, listed, elsewhere=elsewhere)


def read_data(source: str, url: str, asked: Question) -> PageContent | None:
    """
    What the answer of a job system says about the page at `url`, or None when it is nothing
    to use. A list can be empty.
    """
    try:
        data = json.loads(source)
    except (ValueError, RecursionError):
        return None
    if asked.is_job:
        posting = posting_in([data], url, is_answer=True)
        return PageContent(_name_of(posting), posting.text) if posting else None
    found = jobs_in([data], url, fewest=1, page=asked.page)
    if not (found.jobs or asked.start or has_no_jobs(data)):
        return None
    said = data if isinstance(data, Mapping) else {}
    named = (value for key in ("name", "title") if isinstance(value := said.get(key), str))
    mark = said.get("nextPageToken")
    listed = ListPart(
        found.jobs,
        following=asked.after(found.held, found.total, mark if isinstance(mark, str) else ""),
        said=found.total,
        is_unfiltered=bool(asked.left_out - found.chosen_by),
    )
    return PageContent(next(named, ""), "", listed)
