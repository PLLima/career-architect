"""
The Job Digest of one person: what they look for, the jobs that were found, and a look for new
ones. No model works here, so none of it costs anything, and nothing about the person is sent.
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterator, Sequence
from contextlib import closing
from functools import cached_property
from urllib.parse import urlsplit

from src.api.application_schemas import ApplicationSchema, PostingInput
from src.api.digest_schemas import (
    ADDRESS_HINT,
    MAX_SOURCE_NAME,
    ApplicationRequest,
    CopiedPage,
    CopiedPageResult,
    Digest,
    FoundJobDetails,
    FoundJobSchema,
    NewSource,
    as_answer,
)
from src.api.digest_view import DigestNow
from src.api.digest_wishes import FIELD_HINT, DigestSettings
from src.api.sse import format_sse_event
from src.db.applications import ApplicationRepository
from src.db.client import DatabaseClient
from src.db.followed_positions import read_followed
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import (
    KNOWN_SOURCE,
    MAX_OWN_SOURCES,
    NO_SOURCE,
    TOO_MANY_SOURCES,
    DigestStore,
    LookOvertakenError,
    OwnSource,
)
from src.db.professional_crud import ProfileItemNotFoundError, ProfileNotFoundError
from src.utils.copied_page import read_copied_list
from src.utils.digest_look import Look, LookEnd, LookPlan, OfflineError
from src.utils.digest_person import Person, read_person
from src.utils.digest_reading import told_of
from src.utils.digest_relevance import COPIED
from src.utils.entry_checks import check_line
from src.utils.found_jobs import (
    Decision,
    FoundJob,
    KnownJobs,
    found_job,
    seen_again,
    with_page,
)
from src.utils.job_boards import is_board
from src.utils.job_harvest import JobReader, completed
from src.utils.local_time import local_now, stored_now
from src.utils.looks_under_way import LOOKS
from src.utils.open_jobs import OpenJob
from src.utils.page_reader import read_page
from src.utils.running_work import raise_if_stopped
from src.utils.site_answers import UnreadablePageError

NO_WISH_YET = (
    "Choose at least one field of work under What You Look For, or add an active focus area to "
    "your Career Database. Then look for jobs again."
)
NO_LOOK_YET = "There is no look to go on with yet: look for jobs first."
JOB_GONE = "This job is no longer open: its page is gone."
NO_PAUSE_YET = "The site asks for a pause: try again in a few minutes."
ONLY_FOR_PEOPLE = "The site does not show this job to the app: open its page in your browser."
PAGE_NOT_READ = "The page of this job could not be read: try again later, or open it."
NOT_ABOUT_A_JOB = "This page does not say what the job is about: open it in your browser."
NO_COMPANY = (
    "The list does not say which company this job is at: add it with Add Application in "
    "Applications."
)
NO_COUNTRY = (
    "The list does not say in which country this job is: add it with Add Application in "
    "Applications."
)


class NoWishError(RuntimeError):
    """Raised when nobody knows yet what to look for."""

    def __init__(self) -> None:
        super().__init__(NO_WISH_YET)


class NoLookError(RuntimeError):
    """Raised when somebody goes on with a look that never began."""

    def __init__(self) -> None:
        super().__init__(NO_LOOK_YET)


def _own_address(entered: str) -> str:
    """The address of a list, in one form."""
    try:
        address = urlsplit(entered)
        host = (address.hostname or "").encode("idna").decode()
    except (ValueError, UnicodeError) as exc:
        raise ValueError(ADDRESS_HINT) from exc
    is_whole = address.scheme.lower() in {"http", "https"} and "." in host
    if not is_whole or address.username or address.password:
        raise ValueError(ADDRESS_HINT)
    return address._replace(scheme=address.scheme.lower(), fragment="").geturl()


def _same_address(url: str) -> str:
    """The same for two addresses that lead to one list."""
    address = urlsplit(url)
    query = f"?{address.query}" if address.query else ""
    host = (address.hostname or "").removeprefix("www.")
    return f"{host}{address.path.rstrip('/')}{query}"


def _own_key(url: str) -> str:
    return f"own-{hashlib.sha256(_same_address(url).encode()).hexdigest()[:12]}"


class JobDigest:
    """The Job Digest of one person."""

    def __init__(self, db_client: DatabaseClient, professional_id: str | None = None) -> None:
        profile = db_client.get_professional_data(professional_id=professional_id)
        if not isinstance(profile, dict):
            raise ProfileNotFoundError("No career profile was found.")
        self._client, self._profile = db_client, profile
        self._owner_id = profile["_id"]
        self._digests = DigestStore(db_client.db, self._owner_id)
        self._jobs = FoundJobStore(db_client.db, self._owner_id)

    @cached_property
    def _person(self) -> Person:
        return read_person(self._profile, local_now().strftime("%Y-%m"))

    def _now(self) -> DigestNow:
        return DigestNow(
            self._person,
            self._digests.read(),
            read_followed(self._client.db, self._owner_id),
            local_now().date(),
            LOOKS.is_running(self._owner_id),
        )

    def digest(self) -> Digest:
        """Everything that the view shows, as it is now."""
        return self._now().digest(self._jobs)

    def job(self, job_id: str) -> FoundJobDetails:
        """One job with its text and the reasons for its number."""
        return self._now().details(self._jobs.read(job_id))

    # -- What they look for, and where ------------------------------------------------------------

    def save_settings(self, settings: DigestSettings) -> Digest:
        """Replace what they look for."""
        there = {choice.key for choice in self._person.choices}
        if settings.fields and not there.issuperset(settings.fields):
            raise ValueError(FIELD_HINT)
        self._digests.save_settings(settings)
        return self.digest()

    def switch(self, keys: Sequence[str], *, is_on: bool) -> Digest:
        """Have the next look read some lists, or not. All of them have to be there."""
        if not {source.key for source in self._now().sources}.issuperset(keys):
            raise ValueError(NO_SOURCE)
        self._digests.switch(keys, is_on=is_on)
        return self.digest()

    def add_source(self, entered: NewSource, reader: JobReader | None = None) -> Digest:
        """Add a list, once it could be read. The record is changed in one write at the end."""
        url = _own_address(entered.url)
        now = self._now()
        if _same_address(url) in {_same_address(source.url) for source in now.sources}:
            raise ValueError(KNOWN_SOURCE)
        if len(now.stored.own_sources) >= MAX_OWN_SOURCES:
            raise ValueError(TOO_MANY_SOURCES)
        try:
            jobs = (reader or JobReader()).read_list(url).jobs
        except UnreadablePageError as exc:
            told = told_of(exc)
            again = " Try again later." if told.can_change else ""
            raise ValueError(f"{told.message}{again}") from exc
        raise_if_stopped()
        companies = {job.company for job in jobs}
        named = companies.pop() if len(companies) == 1 and is_board(url) else ""
        host = (urlsplit(url).hostname or "").removeprefix("www.")
        name = entered.name or check_line(named[:MAX_SOURCE_NAME], MAX_SOURCE_NAME) or host
        self._digests.add_source(OwnSource(key=_own_key(url), name=name, url=url))
        return self.digest()

    def remove_source(self, key: str) -> Digest:
        """Forget a list that the person added."""
        if all(own.key != key for own in self._digests.read().own_sources):
            raise ProfileItemNotFoundError(NO_SOURCE)
        self._digests.remove_source(key)
        return self.digest()

    # -- The jobs ---------------------------------------------------------------------------------

    def decide(self, job_id: str, decision: Decision) -> FoundJobSchema:
        """Store what the person thinks of a job."""
        return self._now().job(self._jobs.decide(job_id, decision))

    def read_copied_page(self, page: CopiedPage) -> CopiedPageResult:
        """
        Keep the jobs that fit of a page that was copied in the browser. No page of the site is
        opened, so a job whose title says too little is kept, too. New jobs are stored first.
        """
        copied = read_copied_list(page.html, page.source)
        self._jobs.prepare()
        judge = self._now().relevance.judge
        known, now = KnownJobs(self._jobs.every(with_texts=True)), stored_now()
        added: dict[str, FoundJob] = {}
        again: dict[str, tuple[FoundJob, FoundJob]] = {}
        left_out = 0
        for listed in copied.jobs:
            job = found_job(listed, source=f"{COPIED}{copied.site}", now=now)
            if job is None:
                continue
            there = known.find(job)
            its = seen_again(there, job) if there else job
            judged = judge.judge(its)
            if there is None and judged.left_out:
                left_out += 1
                if judged.is_something_else:
                    continue
            if there is None or its.identity in added:
                added[its.identity] = its
            else:
                again[its.identity] = (again.get(its.identity, (there,))[0], its)
            known.put(its)
        self._jobs.add(list(added.values()))
        for before, after in again.values():
            self._jobs.change(before, after)
        return CopiedPageResult(
            digest=self.digest(),
            read=len(copied.jobs),
            added=sum(not judge.judge(job).left_out for job in added.values()),
            known=len(again),
            left_out=left_out,
        )

    def read_text(self, job_id: str) -> FoundJobDetails:
        """Open the page of one job, because the person asked for it, and keep its text."""
        job = self._jobs.read(job_id)
        try:
            page = read_page(job.url)
        except UnreadablePageError as exc:
            if exc.status in {404, 410}:
                self._jobs.change(job, job.model_copy(update={"closed_at": stored_now()}))
                raise ValueError(JOB_GONE) from exc
            if exc.status == 429:
                raise ValueError(NO_PAUSE_YET) from exc
            is_refused = told_of(exc).status == "refused"
            raise ValueError(ONLY_FOR_PEOPLE if is_refused else PAGE_NOT_READ) from exc
        raise_if_stopped()
        if page.jobs or page.has_no_posting or not page.text.strip():
            raise ValueError(NOT_ABOUT_A_JOB)
        listed = OpenJob(job.title, job.url, job.company, job.places, contract=job.contract)
        read = with_page(job, completed(listed, page.text))
        self._jobs.change(job, read)
        return self._now().details(read)

    def add_to_applications(self, job_id: str, also: ApplicationRequest) -> ApplicationSchema:
        """
        The application of a job: the one that it has, the open one for the same position, or a
        new one. It is stored first and linked then, so that a stop in between leaves an
        application that doing it again finds.
        """
        job = self._jobs.read(job_id)
        applications = ApplicationRepository(self._client, str(self._owner_id))
        followed = read_followed(self._client.db, self._owner_id)
        if there := followed.joined_by(job):
            if there != str(job.application_id):
                self._jobs.link(job, there)
            return applications.read(there)
        company = job.company or also.company
        if not company:
            raise ValueError(NO_COMPANY)
        chosen = [place.country for place in self._digests.read().settings.places]
        # A job in several countries is one position: the country that they look for counts.
        its = next((one for one in job.countries if one in chosen), next(iter(job.countries), ""))
        if not (country := also.country or its):
            raise ValueError(NO_COUNTRY)
        posting = PostingInput(
            company=company, title=job.title, country=country, description=job.text, status="open"
        )
        application = applications.follow(posting, source="job_digest")
        self._jobs.link(job, application.id)
        return application

    # -- A look for new jobs ----------------------------------------------------------------------

    def start_look(self, *, goes_on: bool, reader: JobReader | None = None) -> Iterator[str]:
        """
        Begin a look, which is counted before anything is asked of a site, or go on with the
        last one. The events of the run do the rest.
        """
        end = LOOKS.begin(self._owner_id)
        try:
            raise_if_stopped()
            if not self._now().relevance.judge.wanted.has_wish:
                raise NoWishError
            if not goes_on:
                self._digests.begin_look(local_now().date().isoformat())
            now = self._now()
            if now.stored.look is None:
                raise NoLookError
            look = Look(
                LookPlan(now.stored.look, now.stored, now.chosen),
                now.relevance,
                self._digests,
                self._jobs,
                reader=reader or JobReader(),
                end=end,
            )
        except BaseException:
            LOOKS.ended(self._owner_id, end)
            raise
        return self._events_of(look, end)

    def _events_of(self, look: Look, end: LookEnd) -> Iterator[str]:
        try:
            with closing(look.run()) as steps:
                for progress in steps:
                    yield format_sse_event("progress", as_answer(progress))
        except (OfflineError, LookOvertakenError) as exc:
            yield format_sse_event("error", {"message": str(exc)})
            return
        finally:
            LOOKS.ended(self._owner_id, end)
        yield format_sse_event("done", {"digest": as_answer(self.digest())})
