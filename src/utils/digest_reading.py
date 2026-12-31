"""
What a look reads at one source of the Job Digest: the jobs of all its lists, or why there are
none, and what is remembered about it. Nothing is stored here (`digest_look.py`).

A site that refuses, fails or changes says nothing about its jobs. Only a list that was read to
its end does, and not when it suddenly has far fewer jobs than before.
"""

from __future__ import annotations

import logging
from collections.abc import Collection, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Final

from src.api.digest_schemas import SourceStatus
from src.db.digest_states import LeftOut, ListMemory, SourceState
from src.utils.company_names import is_company
from src.utils.count_of import count_of
from src.utils.found_jobs import FoundJob, found_job, seen_again
from src.utils.job_harvest import NOT_A_LIST, NOT_ALLOWED, JobReader
from src.utils.job_sources import Source
from src.utils.job_wishes import Judgment
from src.utils.local_time import stored_now
from src.utils.narrowed_lists import Sought, english_name
from src.utils.open_jobs import Harvest, OpenJob
from src.utils.site_answers import (
    BROWSER_ONLY,
    LOGIN,
    NOT_FOUND,
    NOT_PUBLIC,
    NOT_REACHED,
    TOO_SLOW,
    UnreadablePageError,
)

logger = logging.getLogger(__name__)

MAX_LEFT_OUT: Final = 25
# A list with at least so many jobs does not lose more than half of them from one look to the
# next. When it seems so, its site may only have changed.
MIN_TO_NOTICE: Final = 10

MAX_LEFT_OUT_URL: Final = 500

PAUSE_ASKED = "The site asks for a pause."
ONLY_IN_BROWSER = (
    "The site shows this list only in a browser: open it there, and copy the page instead."
)
LIST_GONE = "There is no list at this address any more."
NOT_NOW = "The site could not be reached."
NO_ANSWER = "The site did not show its list."
NOT_READ = "The app could not read this list."
NOT_ON_THE_INTERNET = "This address is not on the public internet, so the app does not open it."
_NEXT_LOOK = "The next look tries again."
NOTHING_THERE = "This site has no list for the levels and fields that you look for."
FAR_FEWER = (
    "This list has far fewer jobs than before. The missing ones stay open until the next look "
    "finds the same."
)
NOT_TO_ITS_END = "The app could not read this list to its end."
_CONNECTION: Final = frozenset({NOT_FOUND, NOT_REACHED, TOO_SLOW})


@dataclass(frozen=True)
class Told:
    """What a list that cannot be read means for the person."""

    status: SourceStatus
    message: str
    # Whether it can be there at another time.
    can_change: bool = False

    @property
    def in_a_look(self) -> str:
        """What is said about it after a look."""
        return f"{self.message} {_NEXT_LOOK}" if self.can_change else self.message


_NO_ANSWER: Final = Told("failed", NO_ANSWER, can_change=True)
_TOLD: Final = {
    NOT_ALLOWED: Told("refused", NOT_ALLOWED),
    LOGIN: Told("refused", ONLY_IN_BROWSER),
    BROWSER_ONLY: Told("refused", ONLY_IN_BROWSER),
    NOT_PUBLIC: Told("failed", NOT_ON_THE_INTERNET),
    NOT_A_LIST: Told("failed", NOT_A_LIST),
    NOT_READ: Told("failed", NOT_READ, can_change=True),
    **dict.fromkeys(_CONNECTION, Told("failed", NOT_NOW, can_change=True)),
}


def told_of(problem: UnreadablePageError) -> Told:
    """Why a list cannot be read, and what to do."""
    if problem.status == 429:
        return Told("refused", PAUSE_ASKED, can_change=True)
    if problem.status in {404, 410}:
        return Told("gone", LIST_GONE)
    return _TOLD.get(str(problem), _NO_ANSWER)


@dataclass(frozen=True)
class ReadList:
    """One list of a source: its jobs, or why there are none."""

    url: str
    harvest: Harvest | None = None
    problem: UnreadablePageError | None = None

    @property
    def is_whole(self) -> bool:
        """Whether a job that is not on it is gone."""
        return self.harvest is not None and self.harvest.is_whole

    def is_suddenly_smaller(self, before: ListMemory | None) -> bool:
        """Whether it has far fewer jobs than before, and no look has found that yet."""
        if self.harvest is None or before is None or before.is_smaller:
            return False
        count = len(self.harvest.jobs)
        return self.is_whole and before.count >= MIN_TO_NOTICE and 2 * count < before.count


def list_key(source: Source, url: str) -> str:
    """How a job says that it is on a list of a source."""
    return f"{source.key} {url}"


@dataclass
class SourceFind:
    """What a look finds at one source."""

    source: Source
    lists: Sequence[ReadList]
    # What the look before found there.
    before: SourceState | None = None
    # By their identities, in the order of the lists: as they are kept, and as they were read.
    jobs: dict[str, tuple[FoundJob, OpenJob]] = field(default_factory=dict)
    judged: dict[str, Judgment] = field(default_factory=dict)
    # How many pages have to be opened to know what its new jobs are about.
    waiting: int = 0

    @property
    def fitting(self) -> int:
        """How many of its jobs fit. One that only its text can tell about is not known yet."""
        return sum(not (one.left_out or one.needs_text) for one in self.judged.values())

    @property
    def is_unreached(self) -> bool:
        """Whether there was no connection to its site."""
        reasons = [str(read.problem) for read in self.lists]
        return bool(reasons) and _CONNECTION.issuperset(reasons)

    def memory_of(self, url: str) -> ListMemory | None:
        """What is remembered about one of its lists."""
        lists = self.before.lists if self.before else ()
        return next((memory for memory in lists if memory.url == url), None)

    def lists_that_count(self) -> set[str]:
        """The lists, by their keys, on which a job that is missing is gone."""
        return {
            list_key(self.source, read.url)
            for read in self.lists
            if read.is_whole and not read.is_suddenly_smaller(self.memory_of(read.url))
        }

    def is_old_list(self, key: str) -> bool:
        """Whether the source had a list of this key once, and reads it never again."""
        if not key.startswith(f"{self.source.key} "):
            return False
        every = self.source.every_list()
        return every is not None and key not in {list_key(self.source, url) for url in every}


def _read_list(reader: JobReader, source: Source, url: str, sought: Sought) -> ReadList:
    """A list, or why it cannot be read. One that fails never costs the others."""
    try:
        return ReadList(url, reader.read_list(url, source.system, sought))
    except UnreadablePageError as exc:
        return ReadList(url, problem=exc)
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        logger.warning("A list of jobs could not be read: %s", type(exc).__name__)
        return ReadList(url, problem=UnreadablePageError(NOT_READ))


def _completed(listed: OpenJob, source: Source) -> OpenJob:
    """A job with what a list of one employer does not say, because everybody knows it there."""
    if source.employer and not is_company(listed.company):
        listed = replace(listed, company=source.employer)
    if source.home and not listed.places:
        listed = replace(listed, places=(english_name(source.home),))
    return listed


def read_source(
    reader: JobReader, source: Source, sought: Sought, before: SourceState | None = None
) -> SourceFind:
    """All jobs of a source."""
    urls = source.lists_for(sought)
    found = SourceFind(source, [_read_list(reader, source, url, sought) for url in urls], before)
    now = stored_now()
    for read in found.lists:
        for listed in read.harvest.jobs if read.harvest else ():
            named = _completed(listed, source)
            on_list = [list_key(source, read.url)]
            job = found_job(named, source=source.key, lists=on_list, now=now)
            if job is not None:
                there = found.jobs.get(job.identity)
                its = seen_again(there[0], job) if there else job
                found.jobs[job.identity] = (its, named)
    return found


# -- What is remembered ---------------------------------------------------------------------------


def _left_out_of(found: SourceFind) -> Iterator[LeftOut]:
    """The jobs of a wanted level that are not kept, because somebody could miss one of them."""
    for identity, judged in found.judged.items():
        job, _ = found.jobs[identity]
        # Everything about all sources is one record, which has a limit.
        is_short = len(job.url) <= MAX_LEFT_OUT_URL
        if is_short and judged.left_out in ("field", "word", "country"):
            yield LeftOut(title=job.title, url=job.url, why=judged.left_out)


def _remembered(found: SourceFind) -> Iterator[ListMemory]:
    for read in found.lists:
        before = found.memory_of(read.url)
        if before is not None and read.is_suddenly_smaller(before):
            yield before.model_copy(update={"is_smaller": True})
        elif read.harvest is not None and read.is_whole:
            yield ListMemory(url=read.url, count=len(read.harvest.jobs))
        elif before is not None:
            yield before


def _what_is_missing(found: SourceFind, total: int) -> str:
    """Why a source was only partly read, in a sentence; "" when it was read to its end."""
    problems = [told_of(read.problem) for read in found.lists if read.problem]
    if problems:
        return problems[0].in_a_look
    if any(read.is_suddenly_smaller(found.memory_of(read.url)) for read in found.lists):
        return FAR_FEWER
    # Of a large career site, the app reads only a part on purpose.
    if found.source.system or all(read.is_whole for read in found.lists):
        return ""
    if total <= len(found.jobs):
        return NOT_TO_ITS_END
    return f"The app could read {len(found.jobs):,} of {count_of(total, 'job')}."


def state_of(found: SourceFind, look: str, wishes: str = "") -> SourceState:
    """What is stored about a source, once its jobs are."""
    lists = tuple(_remembered(found))
    problems = [told_of(read.problem) for read in found.lists if read.problem]
    if problems and len(problems) == len(found.lists):
        # The jobs, and what else the look before found, stay as they are.
        told = problems[0]
        before = found.before or SourceState(look=look, status=told.status)
        news = {"look": look, "status": told.status, "message": told.in_a_look, "waiting": 0}
        return before.model_copy(update={**news, "asked_at": stored_now()})
    harvests = [read.harvest for read in found.lists if read.harvest]
    total = len(found.jobs) + sum(max(0, h.total - len(h.jobs)) for h in harvests)
    missing = _what_is_missing(found, total)
    return SourceState(
        look=look,
        status="partly" if missing else "read",
        message=missing if found.lists else NOTHING_THERE,
        asked_at=stored_now(),
        read_at=stored_now(),
        wishes=wishes,
        total=total,
        read=len(found.jobs),
        fitting=found.fitting,
        waiting=found.waiting,
        is_whole=all(read.is_whole for read in found.lists),
        is_newest=any(read.harvest and read.harvest.is_newest for read in found.lists),
        left_out=tuple(_left_out_of(found))[:MAX_LEFT_OUT],
        lists=lists,
    )


def is_missing(job: FoundJob, found: SourceFind, there: Mapping[str, Collection[str]]) -> set[str]:
    """
    The lists of a source, by their keys, that do not show a job any more. `there` has the
    identities of the known jobs that each list shows.
    """
    count = found.lists_that_count()
    known = count.intersection(job.lists)
    gone = {key for key in known if job.identity not in there.get(key, ())}
    # A list that the app does not read any more cannot say it.
    return gone | {key for key in job.lists if count and found.is_old_list(key)}
