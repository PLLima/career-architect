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
    DigestSearches,
    DigestSource,
    DigestSources,
    FoundJobDetails,
    FoundJobSchema,
    HiddenJobs,
    JobPlace,
    LeftOutJob,
    LookState,
    Sector,
)
from src.api.digest_wishes import DigestSettings, settings_now, wanted_by
from src.api.fit_view import JobFit, fit_parts
from src.api.posting_view import sorted_posting
from src.db.found_jobs import FoundJobStore
from src.db.job_digest import OwnSource, StoredDigest
from src.utils.digest_fit import FittingJob, JobJudge
from src.utils.digest_person import Person
from src.utils.digest_relevance import COPIED, Followed, Relevance
from src.utils.digest_sources import ListChoice, sought_by
from src.utils.found_jobs import FoundJob
from src.utils.job_boards import is_board
from src.utils.job_fields import FIELDS
from src.utils.job_names import JobNames
from src.utils.job_sources import EVERYWHERE, FORMER, OWN, SECTORS, SOURCES, Source
from src.utils.job_wishes import LeftOutReason
from src.utils.local_time import ENGLISH_MONTHS
from src.utils.narrowed_lists import english_name
from src.utils.open_yourself import CLOSED_SITES, search_sites
from src.utils.shown_places import shown_places

_WAS_READ = frozenset({"read", "partly"})
_HAS_PROBLEM = frozenset({"partly", "refused", "failed", "gone"})
# More names than this say nothing at a glance.
_MOST_NAMES = 12


def _moment(moment: datetime.datetime | None) -> str | None:
    return moment.isoformat() if moment else None


def _chapters(keys: Iterable[str]) -> list[Sector]:
    """These chapters of the lists, in the order in which they are shown."""
    there = frozenset(keys)
    return [Sector(key=key, name=name) for key, name in SECTORS.items() if key in there]


def _day_there(moment: datetime.datetime) -> datetime.date:
    """The day of a moment where the person is."""
    return moment.astimezone().date()


def _as_source(own: OwnSource) -> Source:
    # A job system gives the jobs of one employer, which each of its jobs does not always say.
    return Source(own.key, own.name, own.url, sectors=(OWN,), is_employer=is_board(own.url))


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
        """The settings as they count today."""
        return settings_now(self.person, self.stored.settings)

    @cached_property
    def sources(self) -> tuple[Source, ...]:
        """Every list that can be read."""
        return (*SOURCES, *map(_as_source, self.stored.own_sources))

    @cached_property
    def chosen(self) -> tuple[Source, ...]:
        """The lists that are on."""
        return tuple(one for one in self.sources if one.key not in self.stored.sources_off)

    @cached_property
    def choice(self) -> ListChoice:
        """What decides which of them a look reads."""
        look = self.stored.look
        goes_on = look is not None and look.finished_at is None
        return ListChoice(
            self.relevance.judge.wanted,
            self.stored.states,
            reads_all=self.stored.routine.reads_all,
            look=look.id if look and goes_on else "",
        )

    @cached_property
    def relevance(self) -> Relevance:
        """What decides whether a job is shown."""
        person, chosen = self.person, self.settings
        wanted = wanted_by(person, chosen, self.today)
        keys = frozenset((*(source.key for source in self.chosen), *FORMER))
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
            jobs=self._jobs(jobs, store),
            hidden=self._hidden(jobs),
            not_kept=self.stored.look.not_kept if self.stored.look else 0,
            look=self._look(),
        )

    def digest_sources(self) -> DigestSources:
        """All lists with what the looks have found there, by their chapters."""
        wanted = self.choice.wanted_among(self.sources)
        return DigestSources(
            sectors=_chapters(source.sectors[0] for source in self.sources),
            sources=[
                self._source(source, is_wanted=source.key in wanted) for source in self.sources
            ],
        )

    def searches(self) -> DigestSearches:
        """The sites that a person opens, with searches for what they look for."""
        return DigestSearches(
            sectors=_chapters(key for site in CLOSED_SITES for key in site.sectors),
            sites=search_sites(sought_by(self.relevance.judge.wanted)),
        )

    def _source(self, source: Source, *, is_wanted: bool) -> DigestSource:
        countries = [code for code in source.countries if code != EVERYWHERE]
        about = DigestSource(
            key=source.key,
            name=source.name,
            url=source.page,
            sector=source.sectors[0],
            countries=[english_name(code) for code in countries[:_MOST_NAMES]],
            is_everywhere=EVERYWHERE in source.countries,
            fields=[FIELDS[key].name for key in source.fields if key in FIELDS][:_MOST_NAMES],
            is_on=source.key not in self.stored.sources_off,
            is_wanted=is_wanted,
            credit=source.credit,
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
                "is_newest": state.is_newest,
                "message": message,
                "total": state.total,
                "read": state.read,
                "fitting": state.fitting,
                "left_out": left_out,
            }
        )

    def _look(self) -> LookState:
        stored, look, routine = self.stored, self.stored.look, self.stored.routine
        needs_wish = not self.relevance.judge.wanted.has_wish
        of_look = [s for s in stored.states.values() if look is not None and s.look == look.id]
        chosen = {source.key for source in self.chosen}
        states = [state for key, state in stored.states.items() if key in chosen]
        about = LookState(
            state="never",
            needs_wish=needs_wish,
            starts_by_itself=routine.starts_by_itself,
            reads_all=routine.reads_all,
            lists=len(self.choice.among(self.chosen)),
            lists_on=len(self.chosen),
            problems=sum(state.status in _HAS_PROBLEM for state in states),
        )
        if look is None:
            return about
        is_new_day = look.day != self.today.isoformat()
        is_finished = look.finished_at is not None
        can_begin = not (self.is_looking or needs_wish)
        return about.model_copy(
            update={
                "state": (
                    "running" if self.is_looking else "finished" if is_finished else "unfinished"
                ),
                "last_at": _moment(look.finished_at or look.started_at),
                "is_due": is_new_day and routine.starts_by_itself and can_begin,
                "read_jobs": sum(one.read for one in of_look if one.status in _WAS_READ),
                "waiting_pages": sum(one.waiting for one in of_look),
            }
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
        names = JobNames(job.company for job in jobs)
        return [FoundJobSchema(**self._fields_of(one, names)) for one in fitting]

    @cached_property
    def _names(self) -> dict[str, str]:
        """How the places are called where a job was found."""
        copied = {f"{COPIED}{site.key}": site.name for site in CLOSED_SITES}
        return {**FORMER, **copied, **{source.key: source.name for source in self.sources}}

    def _fields_of(self, fitting: FittingJob, names: JobNames) -> dict[str, Any]:
        """A job as the view shows it."""
        job, look, terms = fitting.job, self.stored.look, fitting.judged.terms
        shown = names.of(job)
        # Jobs of a copied page can be there before the first look.
        new_since = look.day if look else self.today.isoformat()
        sites = [
            self._names.get(key, key.removeprefix(COPIED) if key.startswith(COPIED) else "")
            for key in job.sources
        ]
        return {
            "id": str(job.id),
            "title": job.title,
            "company": job.company,
            "shown_title": shown.title,
            "shown_company": shown.company,
            "company_group": shown.group,
            "places": list(shown_places(job.places)),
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
            "is_new": _day_there(job.first_seen_at).isoformat() >= new_since,
            "is_closed": job.is_closed(self.today.isoformat()),
            "decision": job.decision,
            "application_id": self.followed.application_of(job),
            "sources": [name for name in dict.fromkeys(sites) if name],
            "has_text": bool(job.text_hash),
            "fit": JobFit(score=fitting.fit.score, level=fitting.fit.level),
            "notes": list(fitting.notes),
        }

    def job(self, job: FoundJob, names: JobNames) -> FoundJobSchema:
        """One job, whatever the person looks for now."""
        return FoundJobSchema(**self._fields_of(self._compared(job), names))

    def details(self, job: FoundJob, names: JobNames) -> FoundJobDetails:
        """One job with its text and the reasons for its number."""
        one = self._compared(job)
        asked = {source.key: source.credit for source in self.sources if source.credit}
        return FoundJobDetails(
            **self._fields_of(one, names),
            text=job.text,
            form=sorted_posting(job.text, job.title, job.company),
            fit_parts=fit_parts(one.fit),
            credits=list(dict.fromkeys(asked[key] for key in job.sources if key in asked)),
        )

    def _compared(self, job: FoundJob) -> FittingJob:
        texts = {job.id: job.text}
        return self.relevance.judge.compare([job], lambda _jobs: texts, is_kept=lambda _job: True)[
            0
        ]
