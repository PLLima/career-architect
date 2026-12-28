"""
Reads the page of the public internet that somebody asked for, such as a job posting or the
jobs that a company offers. How a site is asked, and what it does not learn, is in
`site_answers.py`.

No link of a page is followed, except for the next part of a list of jobs at the same site.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx

from src.utils.attached_files import MAX_EXTRACTED_CHARS, read_pdf_text
from src.utils.entry_checks import check_line, check_text
from src.utils.job_lists import ListedJob, list_text, that_fit
from src.utils.page_content import ListPart, PageContent, read_html
from src.utils.site_answers import (
    BROWSER_ONLY,
    HTML_TYPES,
    LOGIN,
    NO_LINK,
    NO_PAGE,
    PASTE,
    PDF_TYPES,
    Answer,
    FindAddresses,
    UnreadablePageError,
    ask_site,
)

# As much of a page as of an attached file: a whole posting with what surrounds it.
MAX_PAGE_CHARS = MAX_EXTRACTED_CHARS
MAX_TITLE_CHARS = 200
MAX_LINK_CHARS = 2_000
# For all of it. A site that says nothing is given up earlier.
MAX_SECONDS = 25.0
# For a list of jobs with all its parts. What was read by then is used.
MAX_LIST_SECONDS = 45.0
MAX_LIST_PARTS = 60

# A page that asks for a password and says no more than this is nothing but a login.
_LOGIN_TEXT = 1_000

TOO_LONG = "This link is too long to be opened: paste the text of the page instead."
NO_TEXT = f"The app finds no text on this page: open it in your browser, and {PASTE}."
NO_PDF_TEXT = f"The app finds no text in this PDF: open it in your browser, and {PASTE}."


@dataclass(frozen=True)
class ReadJobs:
    """The jobs of a list that were read."""

    listed: tuple[ListedJob, ...]
    # How many the site has, when it says so.
    total: int
    # Whether these are all of them, as far as the site says.
    is_whole: bool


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
    if page.asks_password and len(page.text) < _LOGIN_TEXT:
        raise UnreadablePageError(LOGIN)
    if page.needs_browser:
        raise UnreadablePageError(BROWSER_ONLY)
    return page


def _by_page(part: ListPart | None) -> dict[str, ListedJob]:
    """The jobs of a list by their pages, because a site shows some in several parts."""
    return {job.url or str(job): job for job in part.jobs} if part else {}


def _all_jobs(first: ListPart, read_part: Callable[[str], ListPart | None]) -> ReadJobs:
    """
    The jobs of a list with those of its next parts, until there are no more or the text is
    full. A part that cannot be read ends it, and what was read until then is used.
    """
    jobs, is_new = _by_page(first), True
    others = iter(first.others)
    following, seen = first.following or next(others, None), set[str]()
    while following and following not in seen and len(seen) < MAX_LIST_PARTS:
        if len(list_text(tuple(jobs.values()))) > MAX_PAGE_CHARS:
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
    listed = tuple(that_fit(tuple(jobs.values()), MAX_PAGE_CHARS))
    # Without a word of the site, their number is known at the end of the list.
    total = max(first.said, len(jobs) if following is None else 0)
    is_whole = following is None and len(listed) == total and not first.goes_on
    return ReadJobs(listed, total if total > len(listed) else 0, is_whole)


# LinkedIn shows a job on a page of its own, or next to the list that it was found in. The rest
# of such an address tells LinkedIn where and by whom it was found.
_LINKEDIN_JOB_RE = re.compile(
    r"^/(?:comm/)?jobs/"
    r"(?:view/(?:[^/?]*-)?(\d+)/?(?:\?|$)|[^?]*\?(?:.*&)?currentJobId=(\d+)(?:&|$))"
)


def _page_meant(url: httpx.URL) -> httpx.URL:
    """The page of the job that a link to LinkedIn shows; any other address stays as it is."""
    found = _LINKEDIN_JOB_RE.search(url.raw_path.decode("ascii"))
    if not found or not re.search(r"(?:^|\.)linkedin\.com$", url.host):
        return url
    return httpx.URL(f"https://www.linkedin.com/jobs/view/{found[1] or found[2]}/")


def read_page(
    link: str,
    *,
    find: FindAddresses | None = None,
    transport: httpx.BaseTransport | None = None,
) -> ReadPage:
    """
    The page at `link`, or an `UnreadablePageError` that says why not. It ends when nobody waits
    for it any more (`run_for_page`).
    """
    if len(link) > MAX_LINK_CHARS:
        raise UnreadablePageError(TOO_LONG)
    if re.search(r"\s", link):
        raise UnreadablePageError(NO_LINK)
    try:
        asked = httpx.URL(link)
    except httpx.InvalidURL as exc:
        raise UnreadablePageError(NO_LINK) from exc
    url = _page_meant(asked)
    started = time.monotonic()
    answer = ask_site(str(url), started + MAX_SECONDS, find=find, transport=transport)
    content = _read_answer(answer)
    jobs, text = None, content.text
    first = content.listed
    if first:
        ends_at = started + MAX_LIST_SECONDS

        def read_part(address: str) -> ListPart | None:
            part = ask_site(address, ends_at, find=find, transport=transport)
            return _read_answer(part, first).listed

        jobs = _all_jobs(first, read_part)
        text = f"{list_text(jobs.listed)}\n\n{text}"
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
        read_at="" if url.path.strip("/") == asked.path.strip("/") else str(url),
        jobs=jobs,
    )
