"""
The Job Digest as the view shows it: worked out each time from the stored jobs, the settings
and the Career Database, so that it never says something that is not so any more.
"""

from __future__ import annotations

import datetime
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import cached_property
from typing import Any

from src.api.digest_schemas import (
    Digest,
    DigestDefaults,
    DigestField,
    DigestSearch,
    DigestSource,
    FoundJobDetails,
    FoundJobSchema,
    HiddenJobs,
    JobFit,
    JobFitPart,
    JobPlace,
    LeftOutJob,
    LookState,
)
from src.api.digest_wishes import DigestSettings, wanted_by
from src.api.posting_view import sorted_posting
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import OwnSource, StoredDigest
from src.utils.digest_fit import FittingJob, JobJudge
from src.utils.digest_person import Person
from src.utils.digest_relevance import COPIED, Followed, Relevance
from src.utils.found_jobs import FoundJob
from src.utils.job_fields import FIELDS
from src.utils.job_harvest import is_board
from src.utils.job_sources import SOURCES, Source, searches_for
from src.utils.job_wishes import LeftOutReason
from src.utils.local_time import ENGLISH_MONTHS

_WAS_READ = frozenset({"read", "partly"})


def _moment(moment: datetime.datetime | None) -> str | None:
    return moment.isoformat() if moment else None


def _day_there(moment: datetime.datetime) -> datetime.date:
    """The day of a moment where the person is."""
    return moment.astimezone().date()


def _as_source(own: OwnSource) -> Source:
    # A job system gives the jobs of one employer, which each of its jobs does not always say.
    return Source(own.key, own.name, own.url, "own", is_employer=is_board(own.url))


@dataclass(frozen=True)
class DigestNow:
    """Everything that decides what the view shows, at one moment."""

    person: Person
    stored: StoredDigest
    followed: Followed
    # Where the person is.
    today: datetime.date
    # Whether a look is under way in this service.
    is_looking: bool

    @cached_property
    def settings(self) -> DigestSettings:
        """The settings without the fields of focus areas that are no longer there."""
        settings = self.stored.settings
        if settings.fields is None:
            return settings
        fields = self.person.fields_now(settings.fields)
        is_lost = not fields and not settings.also
        return settings.model_copy(update={"fields": None if is_lost else fields})

    @cached_property
    def sources(self) -> tuple[Source, ...]:
        """Every list that can be read."""
        return (*SOURCES, *map(_as_source, self.stored.own_sources))

    @cached_property
    def chosen(self) -> tuple[Source, ...]:
        """The lists that are read."""
        return tuple(one for one in self.sources if one.key not in self.stored.sources_off)

    @cached_property
    def relevance(self) -> Relevance:
        """What decides whether a job is shown."""
        person, chosen = self.person, self.settings
        wanted = wanted_by(person, chosen, self.today)
        keys = frozenset(source.key for source in self.chosen)
        return Relevance(JobJudge(person, wanted), keys, self.followed)

    def digest(self, store: FoundJobStore) -> Digest:
        """Everything that the view shows."""
        person, relevance = self.person, self.relevance
        jobs = [
            job for job in store.every() if relevance.is_kept(job) or relevance.is_looked_at(job)
        ]
        return Digest(
            settings=self.settings,
            defaults=DigestDefaults(
                fields=list(person.default_fields), levels=list(person.default_levels)
            ),
            fields=[
                DigestField(
                    key=one.key,
                    name=one.name,
                    chapter=FIELDS[one.key].chapter if one.key in FIELDS else "",
                    origin=one.origin,
                )
                for one in person.choices
            ],
            sources=[self._source(source) for source in self.sources],
            searches=self._searches(),
            jobs=self._jobs(jobs, store),
            hidden=self._hidden(jobs),
            look=self._look(),
        )

    def _source(self, source: Source) -> DigestSource:
        about = DigestSource(
            key=source.key,
            name=source.name,
            url=source.url,
            group=source.group,
            is_on=source.key not in self.stored.sources_off,
        )
        state = self.stored.states.get(source.key)
        if state is None:
            return about
        message = state.message
        if state.read_at and state.status not in _WAS_READ:
            day = _day_there(state.read_at)
            message += f" Its jobs are from {ENGLISH_MONTHS[day.month - 1]} {day.day}, {day.year}."
        left_out = [LeftOutJob(title=j.title, url=j.url, why=j.why) for j in state.left_out]
        return about.model_copy(
            update={
                "read_at": _moment(state.read_at),
                "status": state.status,
                "message": message,
                "total": state.total,
                "read": state.read,
                "fitting": state.fitting,
                "left_out": left_out,
            }
        )

    def _searches(self) -> list[DigestSearch]:
        wanted = self.relevance.judge.wanted
        countries = [place.country for place in self.settings.places]
        found = searches_for(wanted.fields, wanted.levels, countries)
        return [
            DigestSearch(
                site=one.site, field=FIELDS[one.field].name, country=one.country, url=one.url
            )
            for one in found
        ]

    def _look(self) -> LookState:
        stored, look, today = self.stored, self.stored.look, self.today.isoformat()
        left = stored.looks_left(today)
        needs_wish = not self.relevance.judge.wanted.has_wish
        if look is None:
            return LookState(state="never", left_today=left, needs_wish=needs_wish)
        done = [stored.states[one.key] for one in self.chosen if stored.is_done(one.key)]
        # A list that was chosen after today's look is read by going on.
        is_whole = look.day != today or len(done) == len(self.chosen)
        is_finished = look.finished_at is not None and is_whole
        return LookState(
            state="running" if self.is_looking else "finished" if is_finished else "unfinished",
            last_at=_moment(look.finished_at or look.started_at),
            is_due=look.day != today and not self.is_looking and not needs_wish,
            needs_wish=needs_wish,
            left_today=left,
            read_jobs=sum(state.read for state in done if state.status in _WAS_READ),
            waiting_pages=sum(state.waiting for state in done),
        )

    # -- The jobs ---------------------------------------------------------------------------------

    def _hidden(self, jobs: Iterable[FoundJob]) -> list[HiddenJobs]:
        """The open jobs that only miss a detail, by what it is."""
        relevance, today = self.relevance, self.today.isoformat()
        reasons: Counter[LeftOutReason] = Counter()
        for job in jobs:
            judged = relevance.judge.judge(job)
            is_shown = relevance.is_kept(job) or not judged.left_out
            is_over = job.is_closed(today) or job.decision == "dismissed"
            if judged.left_out and not (is_shown or is_over or judged.is_something_else):
                reasons[judged.left_out] += 1
        return [HiddenJobs(why=why, count=count) for why, count in reasons.most_common()]

    def _jobs(self, jobs: Sequence[FoundJob], store: FoundJobStore) -> list[FoundJobSchema]:
        """The jobs that fit, and those that the person did something with, the best first."""
        relevance = self.relevance
        fitting = relevance.judge.compare(jobs, store.texts_of, is_kept=relevance.is_kept)
        fitting.sort(key=lambda one: (one.fit.score, one.job.first_seen_at), reverse=True)
        return [FoundJobSchema(**self._fields_of(one)) for one in fitting]

    @cached_property
    def _names(self) -> dict[str, str]:
        return {source.key: source.name for source in self.sources}

    def _fields_of(self, fitting: FittingJob) -> dict[str, Any]:
        """A job as the view shows it."""
        job, look, terms = fitting.job, self.stored.look, fitting.judged.terms
        sites = [
            key.removeprefix(COPIED) if key.startswith(COPIED) else self._names.get(key, "")
            for key in job.sources
        ]
        return {
            "id": str(job.id),
            "title": job.title,
            "company": job.company,
            "places": list(job.places),
            "countries": list(job.countries),
            "where": [
                JobPlace(country=place.country, region=place.region)
                for place in fitting.judged.where
            ],
            "workplace": job.workplace,
            "contract": job.contract,
            "works": terms.workplace,
            "contracts": list(terms.contracts),
            "hours": list(terms.hours),
            "pay": terms.pay,
            "starts": terms.starts,
            "lasts": terms.lasts,
            "experience": terms.experience,
            "open": list(fitting.judged.open),
            "level": fitting.level,
            "fields": list(fitting.judged.fields),
            "url": job.url,
            "posted_at": job.posted_at or None,
            "first_seen_at": _moment(job.first_seen_at),
            "is_new": look is not None and _day_there(job.first_seen_at).isoformat() >= look.day,
            "is_closed": job.is_closed(self.today.isoformat()),
            "decision": job.decision,
            "application_id": self.followed.application_of(job),
            "sources": [name for name in dict.fromkeys(sites) if name],
            "has_text": bool(job.text_hash),
            "fit": JobFit(score=fitting.fit.score, level=fitting.fit.level),
            "notes": list(fitting.notes),
        }

    def job(self, job: FoundJob) -> FoundJobSchema:
        """One job, whatever the person looks for now."""
        return FoundJobSchema(**self._fields_of(self._compared(job)))

    def details(self, job: FoundJob) -> FoundJobDetails:
        """One job with its text and the reasons for its number."""
        one = self._compared(job)
        parts = [
            JobFitPart(
                name=part.name,
                percent=part.percent,
                share=part.share,
                met=list(part.met),
                missing=list(part.missing),
                reason=part.reason,
            )
            for part in one.fit.parts
        ]
        return FoundJobDetails(
            **self._fields_of(one),
            text=job.text,
            form=sorted_posting(job.text, job.title, job.company),
            fit_parts=parts,
        )

    def _compared(self, job: FoundJob) -> FittingJob:
        texts = {job.id: job.text}
        return self.relevance.judge.compare([job], lambda _jobs: texts, is_kept=lambda _job: True)[
            0
        ]
