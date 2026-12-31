"""
One look for new jobs: reads every source that somebody chose, several at a time, and keeps the
jobs that fit, without a model.

A look can end anywhere, and goes on where it was. The jobs of a source are stored first, and
that the source was read last: whatever is missing in between is read again, and what is there
already is found again. The pages of new jobs are opened one after the other, each is stored at
once, and only so many are opened in one look.
"""

from __future__ import annotations

import logging
import queue
import threading
import time
from collections.abc import Generator, Iterator, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from dataclasses import dataclass
from typing import Final

from src.api.digest_schemas import LookProgress
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import DigestStore, LookRecord, SourceState, StoredDigest
from src.utils.digest_reading import SourceFind, is_missing, read_source, state_of
from src.utils.digest_relevance import Relevance
from src.utils.found_jobs import (
    FoundJob,
    KnownJobs,
    seen_again,
    with_page,
    without_lists,
)
from src.utils.job_harvest import JobReader
from src.utils.job_sources import Source
from src.utils.job_wishes import Judgment
from src.utils.local_time import stored_now
from src.utils.open_jobs import OpenJob
from src.utils.running_work import (
    WORK,
    RunStoppedError,
    stop_of_this_run,
    stoppable_run,
)
from src.utils.site_answers import UnreadablePageError

logger = logging.getLogger(__name__)

SOURCES_AT_ONCE: Final = 4
MAX_PAGES: Final = 200
MAX_LOOK_SECONDS: Final = 600.0
# A page that could not be read is tried again by the next look, but not for ever.
MAX_PAGE_TRIES: Final = 2

OFFLINE = (
    "None of the sites could be reached. Check your internet connection, and go on with the look."
)


class OfflineError(RuntimeError):
    """Raised when a look reached no site at all, so that it says nothing about any of them."""

    def __init__(self) -> None:
        super().__init__(OFFLINE)


class LookEnd(threading.Event):
    """Set once nobody waits for the look any more, or once it took long enough."""

    def __init__(self, seconds: float = MAX_LOOK_SECONDS) -> None:
        super().__init__()
        self._ends_at = time.monotonic() + seconds
        self._stop: threading.Event | None = None

    def follow(self, stop: threading.Event | None) -> None:
        """End together with the run that shows the look."""
        self._stop = stop

    @property
    def is_stopped(self) -> bool:
        """Whether somebody ended it."""
        return super().is_set() or WORK.leaving or bool(self._stop and self._stop.is_set())

    def is_set(self) -> bool:
        """Asked again each time, because nothing tells the look about it."""
        return self.is_stopped or time.monotonic() > self._ends_at


class _Pages:
    """How many pages a look may still open."""

    def __init__(self, left: int) -> None:
        self._left = left
        self._lock = threading.Lock()

    def take(self) -> bool:
        """Whether one more may be opened, which counts it."""
        with self._lock:
            self._left -= 1
            return self._left >= 0


@dataclass(frozen=True)
class LookPlan:
    """What a look reads."""

    look: LookRecord
    digest: StoredDigest
    # Those that are on, also the ones that this look has read already.
    sources: Sequence[Source]

    @property
    def left(self) -> list[Source]:
        """The sources that the look has not read yet."""
        return [source for source in self.sources if not self.digest.is_done(source.key)]


class Look:  # pylint: disable=too-many-instance-attributes
    """One look, or what is left of it. `run` can be used once."""

    def __init__(
        self,
        plan: LookPlan,
        relevance: Relevance,
        digests: DigestStore,
        jobs: FoundJobStore,
        *,
        reader: JobReader,
        end: LookEnd,
    ) -> None:
        self._plan, self._relevance, self._judge = plan, relevance, relevance.judge
        self._digests, self._jobs = digests, jobs
        self._reader, self._end = reader, end
        # Whoever holds it changes what is known and stored about the jobs.
        self._storing = threading.Lock()
        self._known = KnownJobs()
        self._pages = _Pages(MAX_PAGES)
        self._news: queue.SimpleQueue[LookProgress] = queue.SimpleQueue()
        self._progress = LookProgress(
            done=0, total=len(plan.sources), source="", read_jobs=0, new_jobs=0
        )
        self._counting = threading.Lock()
        # The sources that were not reached, as long as no other one was, either.
        self._unreached: list[tuple[str, SourceState]] | None = []

    # -- The run ----------------------------------------------------------------------------------

    def run(self) -> Generator[LookProgress]:
        """
        Read what is left, and say how far it is. It raises `RunStoppedError` when somebody ends
        it, and just ends when it took long enough: the rest is left for later then.
        """
        self._end.follow(stop_of_this_run())
        self._jobs.prepare()
        self._recall()
        yield self._progress
        with ThreadPoolExecutor(SOURCES_AT_ONCE, thread_name_prefix="job-digest") as pool:
            tasks = [pool.submit(self._read_in_thread, source) for source in self._plan.left]
            try:
                yield from self._watch(tasks)
            finally:
                if not all(task.done() for task in tasks):
                    # What has not begun never does, and the rest ends at its next step.
                    self._end.set()
                    pool.shutdown(cancel_futures=True)
        if any(task.exception() for task in tasks):
            return
        if self._unreached:
            raise OfflineError
        self._jobs.remove(self._relevance.forgotten(self._known, stored_now()))
        self._digests.finish_look(self._plan.look)

    def _recall(self) -> None:
        """What is known already, also from this look before it was stopped."""
        plan, started_at = self._plan, self._plan.look.started_at
        self._known = KnownJobs(self._jobs.every(with_texts=True))
        opened = sum(bool(j.page_read_at and j.page_read_at >= started_at) for j in self._known)
        self._pages = _Pages(MAX_PAGES - opened)
        done = [plan.digest.states[s.key] for s in plan.sources if plan.digest.is_done(s.key)]
        read = [state for state in done if state.read_at and state.read_at >= started_at]
        new = [job for job in self._known if job.first_seen_at >= started_at]
        self._unreached = None if done else []
        self._progress = self._progress.model_copy(
            update={
                "done": len(done),
                "read_jobs": sum(state.read for state in read),
                "new_jobs": sum(not self._judge.judge(job).left_out for job in new),
            }
        )

    def _watch(self, tasks: Sequence[Future[None]]) -> Iterator[LookProgress]:
        """The news of the threads, until all of them ended or one of them cannot go on."""
        waiting = set(tasks)
        while waiting:
            ended, waiting = wait(waiting, timeout=0.2, return_when=FIRST_COMPLETED)
            while not self._news.empty():
                yield self._news.get()
            if self._end.is_stopped:
                raise RunStoppedError
            for problem in (task.exception() for task in ended):
                # Without the database, no other source can be stored, either.
                if problem and not isinstance(problem, RunStoppedError):
                    raise problem

    def _read_in_thread(self, source: Source) -> None:
        with stoppable_run(self._end):
            self._tell(source)
            before = self._plan.digest.states.get(source.key)
            found = read_source(self._reader, source, self._judge.wanted, before)
            self._store_jobs(found)
            self._open_pages(found)
            self._store_state(found)

    def _tell(self, source: Source, **more: int) -> None:
        """Say what was found since the last time."""
        with self._counting:
            now = self._progress
            sums = {name: getattr(now, name) + value for name, value in more.items()}
            self._progress = now.model_copy(update={**sums, "source": source.name})
            self._news.put(self._progress)

    # -- The jobs of a list -----------------------------------------------------------------------

    def _store_jobs(self, found: SourceFind) -> None:
        """
        Store what the lists of a source say: the jobs that fit, or that only miss a detail, the
        known ones that are still there, and those that are gone.
        """
        new: dict[str, FoundJob] = {}
        same: list[FoundJob] = []
        there: dict[str, set[str]] = {}
        with self._storing:
            for job, _ in found.jobs.values():
                known = self._known.find(job)
                # What an older version of the app found in its text is brought up to date, too.
                now = seen_again(known, job).with_facts() if known else job
                found.judged[job.identity] = judged = self._judge.judge(now)
                for key in job.lists:
                    there.setdefault(key, set()).add(now.identity)
                if known is None and (judged.is_something_else or judged.needs_text):
                    continue
                if known is None or now.identity in new:
                    new[now.identity] = now = now.with_facts()
                elif now.model_copy(update={"last_seen_at": known.last_seen_at}) == known:
                    same.append(now)
                else:
                    now = self._jobs.change(known, now)
                self._known.put(now)
            for job in self._jobs.add(list(new.values())):
                self._known.put(job)
            self._jobs.saw(same, stored_now())
            self._close_missing(found, there)
        shown = sum(not self._judge.judge(job).left_out for job in new.values())
        self._tell(found.source, read_jobs=len(found.jobs), new_jobs=shown)

    def _close_missing(self, found: SourceFind, there: dict[str, set[str]]) -> None:
        """Close the jobs that no list shows any more."""
        for job in self._known:
            if gone := is_missing(job, found, there):
                left = without_lists(job, gone, stored_now())
                self._known.put(self._jobs.change(job, left))

    def _store_state(self, found: SourceFind) -> None:
        """Store that a source was read, which is what makes it done."""
        state = state_of(found, self._plan.look.id)
        with self._storing:
            if self._unreached is not None and found.is_unreached:
                # Without a connection all of them fail, and none of them is to blame.
                self._unreached.append((found.source.key, state))
            else:
                for key, unreached in self._unreached or ():
                    self._digests.save_state(key, unreached)
                self._unreached = None
                self._digests.save_state(found.source.key, state)
        self._tell(found.source, done=1)

    # -- The pages of new jobs --------------------------------------------------------------------

    def _open_pages(self, found: SourceFind) -> None:
        """Open the pages of the new jobs that fit, or that only their text can tell about."""
        for identity, (seen, listed) in found.jobs.items():
            with self._storing:
                job = self._known.find(seen) or seen
            is_read = job.text_hash or job.page_tries >= MAX_PAGE_TRIES
            if is_read or job.decision == "dismissed" or found.judged[identity].left_out:
                continue
            if not self._pages.take():
                found.waiting += 1
                continue
            try:
                page = self._read_page(listed)
            except UnreadablePageError as exc:
                if exc.status == 429:
                    found.waiting += 1
                elif job.id is not None:
                    # The page says that the job is gone, whatever the list says.
                    self._change(job, job.model_copy(update={"closed_at": stored_now()}))
                continue
            found.judged[identity] = self._store_page(found.source, job, page)

    def _read_page(self, job: OpenJob) -> OpenJob | None:
        """
        A job with its text, or `None` when its page cannot be read. Raises an error for a page
        that is gone, and for a site that asks for a pause.
        """
        try:
            return self._reader.read_job(job)
        except UnreadablePageError as exc:
            if exc.status in {404, 410, 429}:
                raise
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.warning("The page of a job could not be read: %s", type(exc).__name__)
        return None

    def _change(self, job: FoundJob, changed: FoundJob) -> None:
        with self._storing:
            self._known.put(self._jobs.change(job, changed))

    def _store_page(self, source: Source, job: FoundJob, page: OpenJob | None) -> Judgment:
        """
        Store what the page of a job says, in one write. A job that does not fit is stored, too,
        so that no look opens its page again.
        """
        read = with_page(job, page) if page else job
        read = read.model_copy(
            update={"page_tries": job.page_tries + 1, "page_read_at": stored_now()}
        ).with_facts()
        judged = self._judge.judge(read)
        with self._storing:
            twin = self._known.find(read, but=job.identity)
            if twin is not None:
                self._join(twin, read)
            elif job.id is not None:
                self._known.put(self._jobs.change(job, read))
            else:
                for added in self._jobs.add([read]):
                    self._known.put(added)
        is_new = job.id is None and twin is None and not judged.left_out
        self._tell(source, new_jobs=int(is_new))
        return judged

    def _join(self, twin: FoundJob, job: FoundJob) -> None:
        """
        The text shows that a job was found before, somewhere else. The older record gets what
        is new first, so that a stop in between leaves an extra job, never a missing one.
        """
        both = self._jobs.change(twin, seen_again(twin, job))
        if job.id is not None:
            self._jobs.remove([job])
            self._known.forget(job)
        self._known.put(both)
