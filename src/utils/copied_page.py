"""
Reads a list of jobs that somebody copied in their browser, from a site that lets no program
ask for it. Nothing is asked of the site, and nothing of the page is kept but its jobs.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import Final
from urllib.parse import urlsplit

from src.utils.job_harvest import jobs_on
from src.utils.job_sites import site_of
from src.utils.open_jobs import OpenJob
from src.utils.page_content import read_html

ONLY_TEXT = (
    "The app needs the links of the jobs, and this is only text: copy the list from the page "
    "itself in your browser, and paste it here."
)
NO_JOBS = (
    "The app finds no list of jobs in what you pasted: open the list in your browser, select the "
    "whole page, copy it, and paste it here."
)
MAX_PAGE_BYTES: Final = 5_000_000
TOO_LARGE = "This page is larger than 5 MB: copy only the part with the list of jobs."
# How a page is called whose site nobody knows.
NAMELESS: Final = "a copied page"
# Where the lists of these sites are, as the prepared searches call them.
_LISTS: Final = {
    "LinkedIn": "https://www.linkedin.com/jobs/search/",
    "Indeed": "https://www.indeed.com/jobs",
    "Welcome to the Jungle": "https://www.welcometothejungle.com/fr/jobs",
    "Workable": "https://jobs.workable.com/search",
}
_LINK = re.compile(r"""\bhref\s*=\s*["']?(https?://[^\s"'<>]+)""", re.IGNORECASE)
# How a page says where it is: a browser that saves it writes the first one.
_OWN_ADDRESS: Final = (
    re.compile(r"<!-- saved from url=\(\d+\)(https?://\S+)"),
    re.compile(r"""<base\b[^>]*?\bhref\s*=\s*["']?(https?://[^\s"'<>]+)""", re.IGNORECASE),
    re.compile(
        r"""<link\b(?=[^>]*\brel\s*=\s*["']?canonical\b)[^>]*?\bhref\s*=\s*["']?"""
        r"""(https?://[^\s"'<>]+)""",
        re.IGNORECASE,
    ),
)


# Every link to a job at Indeed leads to one address, with the number of the job in its query or
# next to it. A list is found by the addresses of its jobs, so each gets one of its own.
_INDEED_LINK = re.compile(
    r"""<a\b(?=[^>]*\bhref\s*=\s*["']?https?://(?P<host>[\w.-]*\bindeed\.com)/(?:rc|pagead)/clk)"""
    r"""(?=[^>]*(?:\bdata-jk\s*=\s*["']?|[?&;]jk=)(?P<number>[0-9a-f]{16})\b)[^>]*>""",
    re.IGNORECASE,
)
_INDEED_JOB = re.compile(r"(https://[\w.-]+)/jobs/view/([0-9a-f]{16})", re.IGNORECASE)


def _with_own_addresses(html: str) -> str:
    return _INDEED_LINK.sub(r'<a href="https://\g<host>/jobs/view/\g<number>">', html)


def _as_it_opens(job: OpenJob) -> OpenJob:
    return replace(job, url=_INDEED_JOB.sub(r"\1/viewjob?jk=\2", job.url))


@dataclass(frozen=True)
class CopiedList:
    """The jobs of a page that was copied, and how the site is called that it is from."""

    site: str
    jobs: tuple[OpenJob, ...]


def _host_of(url: str) -> str:
    try:
        return urlsplit(url).hostname or ""
    except ValueError:
        return ""


def _same_site(one: str, other: str) -> bool:
    return site_of(urlsplit(one)) == site_of(urlsplit(other))


def _own_host(html: str) -> str:
    """The site that a page says it is from."""
    said = (found[1] for form in _OWN_ADDRESS if (found := form.search(html)))
    return next(filter(None, map(_host_of, said)), "")


def _most_common(hosts: Iterable[str]) -> tuple[str, bool]:
    """The site that most links lead to, and whether more than half of them do."""
    counted = Counter(filter(None, hosts))
    host, count = next(iter(counted.most_common(1)), ("", 0))
    return host, 2 * count > counted.total()


def read_copied_list(html: str, source: str = "") -> CopiedList:
    """The jobs in a copied page. Raises `ValueError` with what to do when there are none."""
    if len(html.encode("utf-8", "replace")) > MAX_PAGE_BYTES:
        raise ValueError(TOO_LARGE)
    if not html.strip():
        raise ValueError(ONLY_TEXT)
    linked, is_most = _most_common(map(_host_of, _LINK.findall(html)))
    own = _own_host(html) or (linked if is_most else "")
    known = _LISTS.get(source, "")
    here = own or linked
    # A site has one address for each country: the page says which one it was.
    is_there = bool(here) and _same_site(known, f"https://{here}")
    address = known if known and not is_there else f"https://{here}/jobs/"
    if not (known or here):
        # Nobody can open the jobs of a page whose links lead nowhere.
        raise ValueError(NO_JOBS)
    page = read_html(_with_own_addresses(html), address)
    jobs = tuple(map(_as_it_opens, jobs_on(page.listed.jobs))) if page.listed else ()
    if not jobs:
        raise ValueError(NO_JOBS)
    named = (name for name, url in _LISTS.items() if own and _same_site(url, f"https://{own}"))
    return CopiedList(source or next(named, own.removeprefix("www.")) or NAMELESS, jobs)
