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

from src.utils.company_names import is_company
from src.utils.job_harvest import completed, jobs_on
from src.utils.job_sites import site_of
from src.utils.open_jobs import MAX_TEXT_CHARS, OpenJob
from src.utils.open_yourself import CLOSED_SITES
from src.utils.page_content import read_html
from src.utils.page_data import named_postings, postings_in
from src.utils.page_tree import read_tree
from src.utils.page_values import values_in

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
# The sites with prepared searches.
_KNOWN: Final = {site.key: site for site in CLOSED_SITES}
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
    """
    The jobs of a page that was copied, and the site that it is from: the key of one with prepared
    searches, or else the name of its host.
    """

    site: str
    jobs: tuple[OpenJob, ...]


def _host_of(url: str) -> str:
    try:
        return urlsplit(url).hostname or ""
    except ValueError:
        return ""


def _same_site(one: str, other: str) -> bool:
    return site_of(urlsplit(one)) == site_of(urlsplit(other))


def _known_at(host: str) -> str:
    """
    The key of the site with prepared searches that is at a host, or nothing. Several employers
    have their jobs at one job system, and a site can have another host for each country.
    """
    here = f"https://{host}"
    at_host = [key for key, site in _KNOWN.items() if _host_of(site.url) == host]
    at_site = [key for key, site in _KNOWN.items() if _same_site(site.url, here)]
    return next((found[0] for found in (at_host, at_site) if len(found) == 1), "") if host else ""


def _own_host(html: str) -> str:
    """The site that a page says it is from."""
    said = (found[1] for form in _OWN_ADDRESS if (found := form.search(html)))
    return next(filter(None, map(_host_of, said)), "")


def _most_common(hosts: Iterable[str]) -> tuple[str, bool]:
    """The site that most links lead to, and whether more than half of them do."""
    counted = Counter(filter(None, hosts))
    host, count = next(iter(counted.most_common(1)), ("", 0))
    return host, 2 * count > counted.total()


def _attach_open_posting(
    jobs: tuple[OpenJob, ...], html: str, address: str
) -> tuple[OpenJob, ...]:
    """
    On split-pane portals (one open job beside the list), attach structured posting text
    only to the matching listed job without altering any other card.
    """
    root = read_tree(html)
    values = tuple(values_in(root))
    postings = postings_in(values, address) or postings_in(named_postings(root), address)
    if len(postings) != 1 or not postings[0].text.strip():
        return jobs
    posting = postings[0]
    url_match = _as_it_opens(OpenJob("", posting.job.url)).url
    title_key = posting.job.title.casefold().strip()
    updated: list[OpenJob] = []
    attached = False
    for job in jobs:
        same_url = bool(url_match) and job.url == url_match
        same_title = bool(title_key) and job.title.casefold().strip() == title_key
        if not attached and not job.text and (same_url or same_title):
            updated.append(completed(job, posting.text[:MAX_TEXT_CHARS]))
            attached = True
        else:
            updated.append(job)
    return tuple(updated)


def read_copied_list(html: str, source: str = "") -> CopiedList:
    """The jobs in a copied page. Raises `ValueError` with what to do when there are none."""
    if len(html.encode("utf-8", "replace")) > MAX_PAGE_BYTES:
        raise ValueError(TOO_LARGE)
    if not html.strip():
        raise ValueError(ONLY_TEXT)
    linked, is_most = _most_common(map(_host_of, _LINK.findall(html)))
    own = _own_host(html) or (linked if is_most else "")
    known = _KNOWN.get(source)
    here = own or linked
    # A site has one address for each country: the page says which one it was.
    is_there = known is None or (bool(here) and _same_site(known.url, f"https://{here}"))
    address = f"https://{here}/jobs/" if known is None or is_there else known.url
    if not (known or here):
        # Nobody can open the jobs of a page whose links lead nowhere.
        raise ValueError(NO_JOBS)
    rewritten = _with_own_addresses(html)
    page = read_html(rewritten, address, prefer_list=True)
    jobs = tuple(map(_as_it_opens, jobs_on(page.listed.jobs))) if page.listed else ()
    if not jobs:
        raise ValueError(NO_JOBS)
    jobs = _attach_open_posting(jobs, rewritten, address)
    site = source or _known_at(own)
    if site in _KNOWN and _KNOWN[site].kind == "employer":
        employer = _KNOWN[site].name
        # Everybody knows there whose jobs these are.
        jobs = tuple(j if is_company(j.company) else replace(j, company=employer) for j in jobs)
    return CopiedList(site or own.removeprefix("www.") or NAMELESS, jobs)
