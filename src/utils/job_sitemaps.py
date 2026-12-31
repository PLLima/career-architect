"""
Reads the sitemaps that employers write for search engines: files with the address of every open
job. They are often the only list of a site that builds its pages in the browser.

An address says what a job is called, and sometimes the town, but not as a person would write
it. So the title is a guess (`OpenJob.is_title_guessed`) until the page of the job is read.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Final
from urllib.parse import unquote, urljoin, urlsplit

from src.utils.job_boards import Ask, Asked
from src.utils.job_feeds import feed_in, name_of, parts_in, text_in
from src.utils.narrowed_lists import in_turn
from src.utils.open_jobs import OpenJob
from src.utils.site_answers import FEED, Answer

# How many files of a large site are read.
_MOST_FILES: Final = 6
_SHORTEST_TITLE: Final = 3
# The part of an address behind which the one of a job comes.
_JOBS = (
    r"(?:jobs?|vacanc(?:y|ies)|vacatures?|(?:nos-)?offres?|annonces?|stellen?(?:angebote?)?"
    r"|positions?|openings?|(?:[a-z-]+-)?emplois?|ofertas?|vagas?|careers?|find-your-job"
    r"|job[-_](?:details?|postings?|offers?)|opportunit(?:y|ies|es))"
)
_JOBS_IN_PATH = re.compile(rf"(?:^|.*/){_JOBS}/(?P<job>.+?)/?$", re.IGNORECASE)
_OF_JOBS = re.compile(
    r"job|vacan|vacature|offre|annonce|stelle|career|emploi|position", re.IGNORECASE
)
# A site that has nothing but jobs does not always say so in their addresses.
_ONLY_JOBS = re.compile(
    r"(?:jobs|careers?|recrut\w*|emplois?|talents?)\.|.*/[^/]*vagas?\b", re.IGNORECASE
)
# "/data-engineer/job/R0137726"
_TITLE_FIRST = re.compile(r"(?:^|.*/)(?P<title>[^/]*-[^/]*)/job/(?P<id>[A-Za-z]{0,4}\w*\d\w*)/?$")
# A site can write the same jobs once for each language: "sitemap-07cbf468-en.xml".
_LANGUAGE = re.compile(r"-(?P<language>[a-z]{2})(?:-[a-z]{2})?\.xml$")
_ID = (
    r"(?:(?:[a-z]{0,4}|[a-z]{1,3}-)\d{3,}[a-z]{0,3}|[0-9a-f]{32}"
    r"|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"
)
_IS_ID = re.compile(rf"{_ID}(?:\.\w+)?|\d+", re.IGNORECASE)
_ID_AROUND = re.compile(
    rf"^{_ID}[-_ ]+|[-_ ]+{_ID}(?:[-_ ]\w{{2}}){{0,2}}(?:\.\w+)?$", re.IGNORECASE
)


def _words_of(part: str) -> str:
    """The words in a part of an address: "data-engineer-1234" is "Data engineer"."""
    words = " ".join(re.sub(r"[-_+]+", " ", _ID_AROUND.sub("", unquote(part))).split())
    return words[:1].upper() + words[1:]


def _job_at(address: str) -> OpenJob | None:
    """The job at an address of a sitemap; None for a page about something else."""
    there = urlsplit(address)
    if titled := _TITLE_FIRST.match(there.path):
        return OpenJob(_words_of(titled["title"]), address, is_title_guessed=True)
    found = _JOBS_IN_PATH.match(there.path)
    parts = (found["job"] if found else there.path.strip("/").split("/")[-1]).split("/")
    named = [part for part in parts if not _IS_ID.fullmatch(part)]
    if not found and not (_ONLY_JOBS.match(f"{there.netloc}{there.path}") and "-" in parts[0]):
        return None
    has_number = re.search(_ID, f"{'/'.join(parts)}?{there.query}", re.IGNORECASE)
    if not named or not has_number:
        # Without a title, only the page could tell what the job is.
        return None
    # "/job/lyon/data-engineer/4832/104928497792"
    has_town = len(parts) == 4 and len(named) == 2 and named == parts[:2]
    title = _words_of(named[1] if has_town else max(named, key=len))
    if len(title) < _SHORTEST_TITLE:
        return None
    places = (_words_of(named[0]),) if has_town else ()
    return OpenJob(title, address, places=places, is_title_guessed=True)


def _in_one_language(addresses: Sequence[str]) -> list[str]:
    """The files of a sitemap, only the English one of those that differ in their language."""
    english = {_LANGUAGE.sub("", one) for one in addresses if one.endswith("-en.xml")}
    return [
        one
        for one in addresses
        if one.endswith("-en.xml") or _LANGUAGE.sub("", one) not in english
    ]


def _read(answer: Answer, files: int) -> Asked | None:
    feed = feed_in(answer)
    if feed is None or name_of(feed) not in {"sitemapindex", "urlset"}:
        return None
    kind = "sitemap" if name_of(feed) == "sitemapindex" else "url"
    addresses = [urljoin(answer.url, text_in(part, "loc")) for part in parts_in(feed, kind)]
    if kind == "url":
        jobs = [job for job in map(_job_at, addresses) if job]
        return Asked(jobs, len(jobs)) if jobs or not addresses or files == 0 else None
    # The files with jobs have it in their name; others are those of articles and pictures.
    named = [one for one in addresses if _OF_JOBS.search(urlsplit(one).path)]
    chosen = _in_one_language(named or addresses)
    if files == 0 or not chosen:
        return None
    asks = [sitemap(one, files=0) for one in chosen[:_MOST_FILES]]
    return Asked((), then=in_turn(asks), is_cut=len(chosen) > _MOST_FILES)


def sitemap(address: str, files: int = _MOST_FILES) -> Ask:
    """The jobs in a sitemap, or in the files that it leads to."""
    return Ask(address, lambda answer: _read(answer, files), FEED)
