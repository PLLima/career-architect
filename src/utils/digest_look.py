"""
One look for new jobs, without a model: reads the lists that can have one for the person, many
at a time but each site slowly, and then opens the pages of the new jobs that fit.

A look can end anywhere, and goes on where it was. The jobs of a list are stored first, and that
it was read last: whatever is missing in between is read again, and what is there already is
found again. The jobs show up as soon as their lists are read. The pages come after all lists,
the newest jobs first, each is stored at once, and only so many are opened in one look.
"""

from __future__ import annotations

import datetime
import heapq
import logging
import math
import queue
import threading
import time
from collections import Counter, defaultdict
from collections.abc import Callable, Generator, Iterator, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from dataclasses import dataclass
from functools import cached_property
from typing import Final
from urllib.parse import urlsplit

from src.api.digest_schemas import LookProgress
from src.db.digest_states import SourceState
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import DigestStore, LookRecord, StoredDigest
from src.utils.digest_reading import SourceFind, is_missing, read_source, state_of
from src.utils.digest_relevance import Relevance
from src.utils.digest_sources import is_fresh, sought_by
from src.utils.found_jobs import (
    FoundJob,
    KnownJobs,
    seen_again,
    with_page,
    without_lists,
)
from src.utils.job_harvest import JobReader, Pace
from src.utils.job_sources import Source
from src.utils.local_time import stored_now
from src.utils.narrowed_lists import Sought
from src.utils.open_jobs import OpenJob
from src.utils.running_work import (
    WORK,
    RunStoppedError,
    stop_of_this_run,
    stoppable_run,
)
from src.utils.site_answers import UnreadablePageError
from src.utils.site_lanes import Lane, lanes_of

logger = logging.getLogger(__name__)

SITES_AT_ONCE: Final = 14
MAX_LOOK_SECONDS: Final = 1_200.0
MAX_PAGES: Final = 400
# A site that wants long pauses does not hold up the end of a look for longer than this.
MAX_PAGE_SECONDS: Final = 120.0
# Of one site. A job system with the jobs of many employers answers with data, which costs it
# less than a page.
MAX_PAGES_OF_A_SITE: Final = 25
MAX_TEXTS_OF_A_SYSTEM: Final = 120
# A page that could not be read is tried again by the next look, but not for ever.
MAX_PAGE_TRIES: Final = 2
# More open jobs than this are more than anybody looks through: only the newest ones are kept.
MAX_JOBS: Final = 3_000
# As old as a job counts whose list does not say when it was posted.
_USUAL_AGE: Final = datetime.timedelta(days=14)
# After so many sites without a connection, and none with one, nobody waits for the others.
_SITES_TO_BE_SURE: Final = 12
# So many lists can be read again after the computer lost its power.
_STATES_AT_ONCE: Final = 20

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


def day_of_job(job: FoundJob) -> str:
    """When a job was posted, or probably was."""
    return job.posted_at or (job.first_seen_at - _USUAL_AGE).date().isoformat()


class _Room:
    """The room for open jobs. When it is full, a newer job takes the place of the oldest one."""

    def __init__(self, most: int = MAX_JOBS) -> None:
        self._most = most
        self._oldest_first: list[tuple[str, str]] = []
        self._inside: set[str] = set()

    def enter(self, job: FoundJob) -> str:
        """Give a job room. Returns the identity of the one that has to leave, or nothing."""
        if job.identity in self._inside:
            return ""
        self._inside.add(job.identity)
        heapq.heappush(self._oldest_first, (day_of_job(job), job.identity))
        if len(self._oldest_first) <= self._most:
            return ""
        _, leaving = heapq.heappop(self._oldest_first)
        self._inside.discard(leaving)
        return leaving

    def leave(self, job: FoundJob) -> None:
        """Give back the room of a job that is gone."""
        if job.identity in self._inside:
            self._inside.discard(job.identity)
            self._oldest_first = [one for one in self._oldest_first if one[1] != job.identity]
            heapq.heapify(self._oldest_first)


@dataclass(frozen=True)
class LookPlan:
    """What a look reads."""

    look: LookRecord
    digest: StoredDigest
    # Also the ones that this look has read already.
    sources: Sequence[Source]


@dataclass(frozen=True)
class _Unread:
    """A new job whose page has to be opened."""

    source: Source
    # As it was found. It is not stored yet when only its text can tell whether it fits.
    job: FoundJob
    listed: OpenJob

    @property
    def address(self) -> str:
        """Where its text is."""
        return self.listed.text_at or self.listed.url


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
        # Whoever holds it changes what is known and stored.
        self._storing = threading.Lock()
        self._known = KnownJobs()
        self._room = _Room(MAX_JOBS)
        self._not_kept = 0
        self._pages_left = MAX_PAGES
        self._pages_end_at = math.inf
        self._news: queue.SimpleQueue[LookProgress] = queue.SimpleQueue()
        self._progress = LookProgress(
            done=0, total=len(plan.sources), source="", read_jobs=0, new_jobs=0
        )
        self._counting = threading.Lock()
        self._states: dict[str, SourceState] = {}
        # The states that are not stored yet, because one question stores many of them.
        self._unsaved: dict[str, SourceState] = {}
        # Whether some site was reached. Until then, nobody knows whether it is the connection.
        self._is_online = False
        self._unreached = 0
        self._unread: list[_Unread] = []

    # -- The run ----------------------------------------------------------------------------------

    def run(self) -> Generator[LookProgress]:
        """
        Read what is left, and say how far it is. It raises `RunStoppedError` when somebody ends
        it, and just ends when it took long enough: the rest is left for later then.
        """
        self._end.follow(stop_of_this_run())
        self._jobs.prepare()
        self._digests.states.prepare()
        left = self._recall()
        yield self._progress
        lanes = lanes_of(left, lambda source: (source.url, source.system))
        try:
            is_over = yield from self._in_lanes(lanes, self._read_list)
            if is_over and left and not self._is_online:
                raise OfflineError
        finally:
            self._save_states()
        is_over = is_over and (yield from self._read_texts())
        if is_over:
            self._jobs.remove(self._relevance.forgotten(self._known, stored_now()))
            self._digests.finish_look(self._plan.look, self._not_kept)

    def _recall(self) -> list[Source]:
        """What is known already, also from this look before it was stopped, and what is left."""
        plan, started_at = self._plan, self._plan.look.started_at
        self._known = KnownJobs(self._jobs.every(with_texts=True))
        for job in self._known:
            if self._takes_room(job):
                self._room.enter(job)
        opened = sum(bool(j.page_read_at and j.page_read_at >= started_at) for j in self._known)
        self._pages_left = MAX_PAGES - opened
        states = plan.digest.states
        done = {one.key for one in plan.sources if plan.digest.is_done(one.key)}
        wishes = self._judge.wish_key
        fresh = {
            one.key
            for one in plan.sources
            if one.key not in done and is_fresh(states.get(one.key), wishes, started_at)
        }
        self._digests.states.count_for(plan.look.id, fresh)
        self._is_online = bool(done or fresh)
        new = [job for job in self._known if job.first_seen_at >= started_at]
        self._progress = self._progress.model_copy(
            update={
                "done": len(done | fresh),
                "read_jobs": sum(states[key].read for key in done | fresh),
                "new_jobs": sum(not self._judge.judge(job).left_out for job in new),
            }
        )
        return [source for source in plan.sources if source.key not in done | fresh]

    def _in_lanes[T](
        self, lanes: Sequence[Lane[T]], read: Callable[[T], None]
    ) -> Generator[LookProgress, None, bool]:
        """Read what is in the lanes, side by side. Returns whether all of it was read."""

        def work(lane: Lane[T]) -> None:
            with stoppable_run(self._end):
                lane.run(read, self._end.wait)

        with ThreadPoolExecutor(SITES_AT_ONCE, thread_name_prefix="job-digest") as pool:
            tasks = [pool.submit(work, lane) for lane in lanes]
            try:
                yield from self._watch(tasks)
            finally:
                if not all(task.done() for task in tasks):
                    # What has not begun never does, and the rest ends at its next step.
                    self._end.set()
                    pool.shutdown(cancel_futures=True)
        return not any(task.exception() for task in tasks)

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
                # Without the database, no other list can be stored, either.
                if problem and not isinstance(problem, RunStoppedError):
                    raise problem

    def _tell(self, name: str, **more: int) -> None:
        """Say what was found since the last time."""
        with self._counting:
            now = self._progress
            sums = {name: max(0, getattr(now, name) + value) for name, value in more.items()}
            self._progress = now.model_copy(update={**sums, "source": name})
            self._news.put(self._progress)

    # -- The lists --------------------------------------------------------------------------------

    @cached_property
    def _sought(self) -> Sought:
        return sought_by(self._judge.wanted)

    def _read_list(self, source: Source) -> None:
        if not self._is_online and self._unreached >= _SITES_TO_BE_SURE:
            raise OfflineError
        self._tell(source.name)
        before = self._plan.digest.states.get(source.key)
        found = read_source(self._reader, source, self._sought, before)
        shown = self._store_jobs(found)
        self._keep_state(found)
        self._tell(source.name, done=1, read_jobs=len(found.jobs), new_jobs=shown)

    def _takes_room(self, job: FoundJob) -> bool:
        """Whether a job counts among those of which there can be too many."""
        is_open = job.closed_at is None and job.decision == "none"
        return is_open and not self._relevance.is_kept(job)

    def _store_jobs(self, found: SourceFind) -> int:
        """
        Store what the lists of a source say: the jobs that fit, or that only miss a detail, the
        known ones that are still there, and those that are gone. Returns how many new ones fit.
        """
        found.judged = {
            identity: self._judge.judge_new(job) for identity, (job, _) in found.jobs.items()
        }
        new: dict[str, FoundJob] = {}
        same: list[FoundJob] = []
        there: defaultdict[str, set[str]] = defaultdict(set)
        with self._storing:
            for job, listed in found.jobs.values():
                known = self._known.find(job)
                judged = found.judged[job.identity]
                if known is None and (judged.is_something_else or judged.needs_text):
                    if judged.needs_text and not judged.left_out:
                        self._leave_for_later(found, job, listed)
                    continue
                # What an older version of the app found in its text is brought up to date, too.
                now = (seen_again(known, job) if known else job).with_facts()
                if known is not None:
                    found.judged[job.identity] = self._judge.judge(now)
                for key in job.lists:
                    there[key].add(now.identity)
                if known is None and not self._has_room_for(now):
                    continue
                if known is None or now.identity in new:
                    new[now.identity] = now
                elif now.model_copy(update={"last_seen_at": known.last_seen_at}) == known:
                    same.append(now)
                else:
                    now = self._jobs.change(known, now)
                self._known.put(now)
                if not found.judged[job.identity].left_out:
                    self._leave_for_later(found, now, listed)
            for job in self._jobs.add([job for key, job in new.items() if self._is_known(key)]):
                self._known.put(job)
            self._jobs.saw(same, stored_now())
            self._close_missing(found, there)
        return sum(not self._judge.judge(job).left_out for job in new.values())

    def _is_known(self, identity: str) -> bool:
        return self._known.at(identity) is not None

    def _has_room_for(self, job: FoundJob) -> bool:
        """Whether a new job is kept. An older one that nobody touched can make room for it."""
        leaving = self._room.enter(job)
        self._not_kept += bool(leaving)
        if leaving == job.identity:
            return False
        if leaving and (old := self._known.at(leaving)) is not None:
            self._known.forget(old)
            if old.id is not None:
                self._jobs.remove([old])
        return True

    def _close_missing(self, found: SourceFind, there: dict[str, set[str]]) -> None:
        """Close the jobs that no list shows any more."""
        for job in self._known:
            if found.source.key not in job.sources:
                continue
            if gone := is_missing(job, found, there):
                left = without_lists(job, gone, stored_now())
                self._known.put(self._jobs.change(job, left))

    def _leave_for_later(self, found: SourceFind, job: FoundJob, listed: OpenJob) -> None:
        """Note a job whose page has to be opened, once all lists are read."""
        if job.text_hash or job.page_tries >= MAX_PAGE_TRIES or job.decision == "dismissed":
            return
        found.waiting += 1
        self._unread.append(_Unread(found.source, job, listed))

    def _keep_state(self, found: SourceFind) -> None:
        """Remember that a source was read, which is what makes it done."""
        state = state_of(found, self._plan.look.id, self._judge.wish_key)
        with self._storing:
            self._is_online = self._is_online or not found.is_unreached
            self._unreached += found.is_unreached
            self._states[found.source.key] = self._unsaved[found.source.key] = state
            # Without a connection all of them fail, and none of them is to blame.
            if self._is_online and len(self._unsaved) >= _STATES_AT_ONCE:
                self._store_states()

    def _store_states(self) -> None:
        self._digests.save_states(self._plan.look.id, self._unsaved)
        self._unsaved = {}

    def _save_states(self) -> None:
        """Store what is not stored yet, also when the look was stopped."""
        with self._storing:
            if self._is_online and self._unsaved:
                self._store_states()

    # -- The pages of new jobs --------------------------------------------------------------------

    def _chosen_pages(self) -> list[_Unread]:
        """The pages that this look opens, those of the newest jobs first."""
        of_site: Counter[str] = Counter()
        chosen: list[_Unread] = []
        for one in sorted(self._unread, key=lambda one: day_of_job(one.job), reverse=True):
            host = urlsplit(one.address).hostname or ""
            site, _ = Pace.site_of(host)
            is_system = one.listed.text_at or site != host
            most = MAX_TEXTS_OF_A_SYSTEM if is_system else MAX_PAGES_OF_A_SITE
            if len(chosen) < self._pages_left and of_site[site] < most:
                of_site[site] += 1
                chosen.append(one)
        return chosen

    def _read_texts(self) -> Generator[LookProgress, None, bool]:
        """Open the pages of the new jobs that fit, or that only their text can tell about."""
        chosen = self._chosen_pages()
        if not chosen:
            return True
        self._progress = self._progress.model_copy(
            update={"phase": "texts", "done": 0, "total": len(chosen), "source": ""}
        )
        yield self._progress
        self._pages_end_at = time.monotonic() + MAX_PAGE_SECONDS
        lanes = lanes_of(chosen, lambda one: (one.address, ""))
        try:
            return (yield from self._in_lanes(lanes, self._read_text))
        finally:
            self._save_states()

    def _read_text(self, one: _Unread) -> None:
        """Open the page of a job, and store what it says. Late ones wait for the next look."""
        if time.monotonic() > self._pages_end_at:
            self._tell(one.source.name, done=1)
            return
        with self._storing:
            job = self._known.find(one.job) or one.job
        delta, is_read = 0, True
        if not job.text_hash:
            try:
                delta = int(self._store_page(job, self._read_page(one.listed)))
            except UnreadablePageError as exc:
                is_read = exc.status != 429
                if is_read:
                    delta = self._page_gone(job)
        if is_read:
            self._count_page(one.source, delta=delta)
        self._tell(one.source.name, done=1, new_jobs=delta)

    def _page_gone(self, job: FoundJob) -> int:
        """
        The page of a job answered 404 or 410. One that was found in this look, and that nobody
        kept, is removed so that it never appears as Closed; any other one is marked closed.
        """
        if job.id is None:
            return 0
        is_unseen = job.first_seen_at >= self._plan.look.started_at
        with self._storing:
            if is_unseen and not self._relevance.is_kept(job) and self._jobs.remove([job]):
                self._known.forget(job)
                self._room.leave(job)
                return -1
            closed = job.model_copy(update={"closed_at": stored_now()})
            self._known.put(self._jobs.change(job, closed))
        return 0

    def _count_page(self, source: Source, *, delta: int) -> None:
        with self._storing:
            state = self._states[source.key]
            news = {
                "waiting": max(0, state.waiting - 1),
                "fitting": max(0, state.fitting + delta),
            }
            changed = state.model_copy(update=news)
            self._states[source.key] = self._unsaved[source.key] = changed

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

    def _store_page(self, job: FoundJob, page: OpenJob | None) -> bool:
        """
        Store what the page of a job says, in one write. A job that does not fit is stored, too,
        so that no look opens its page again. Returns whether it is a new one that fits.
        """
        read = with_page(job, page) if page else job
        read = read.model_copy(
            update={"page_tries": job.page_tries + 1, "page_read_at": stored_now()}
        ).with_facts()
        fits = not self._judge.judge(read).left_out
        with self._storing:
            twin = self._known.find(read, but=job.identity)
            if twin is not None:
                self._join(twin, read)
            elif job.id is not None:
                self._known.put(self._jobs.change(job, read))
            elif not fits or self._has_room_for(read):
                for added in self._jobs.add([read]):
                    self._known.put(added)
        return job.id is None and twin is None and fits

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
