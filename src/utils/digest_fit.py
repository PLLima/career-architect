"""
How well the found jobs fit somebody, worked out whenever the list is asked for, so that it
never says something that the settings or the Career Database do not say any more. What the text
of a job says is stored with it. A text itself is only read for the skills of the person that the
app does not know, and the results are kept in memory for as long as nothing of it changes.
"""

from __future__ import annotations

import threading
from collections import OrderedDict
from collections.abc import Callable, Hashable, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Final, get_args

from src.utils.digest_person import Person
from src.utils.found_jobs import FoundJob
from src.utils.job_fit import (
    Fit,
    Judgment,
    Wanted,
    count_fit,
    judge,
    notes_on,
    tools_named,
)
from src.utils.job_levels import JobLevel
from src.utils.job_text import NO_TEXT, TextFacts, read_facts
from src.utils.job_tools import has_own_tools, own_tools_in, proven_by
from src.utils.match_career import PROOF_SECTIONS, hash_of

# Several times as many as there are jobs, because the settings go back and forth.
_MAX_KEPT: Final = 20_000


class Memory[T]:
    """Keeps the last results of something slow, by everything that they come from."""

    def __init__(self, most: int = _MAX_KEPT) -> None:
        self._most = most
        self._kept: OrderedDict[Hashable, T] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: Hashable) -> T | None:
        """A result, when it is there."""
        with self._lock:
            return self._kept.get(key)

    def put(self, key: Hashable, value: T) -> T:
        """Keep a result, in place of the oldest one when there are too many."""
        with self._lock:
            self._kept[key] = value
            while len(self._kept) > self._most:
                self._kept.popitem(last=False)
        return value


@dataclass(frozen=True)
class _Said:
    """What a job names and asks for."""

    tools: tuple[str, ...]
    notes: tuple[str, ...]


_JUDGED: Final = Memory[Judgment]()
_SAID: Final = Memory[_Said]()
# What an older version of the app stored about a text, read again.
_FACTS: Final = Memory[TextFacts]()
_PROVEN: Final = Memory[bool]()


@dataclass(frozen=True)
class FittingJob:
    """A job with everything that is worked out about it."""

    job: FoundJob
    judged: Judgment
    fit: Fit
    notes: tuple[str, ...]
    level: JobLevel


def _facts_of(job: FoundJob) -> tuple[Hashable, ...]:
    """Everything of a job that is judged."""
    return (job.title, job.contract, job.department, job.places, job.workplace, job.text_hash)


def _depends_on_text(judged: Judgment) -> bool:
    """Whether the text of a job can still change what its list says."""
    return judged.needs_text or (not judged.left_out and judged.levels == ("unclear",))


@dataclass(frozen=True)
class _Wish:
    """What jobs are compared with, and a short text for it, which is compared for every job."""

    wanted: Wanted
    key: str

    @classmethod
    def of(cls, wanted: Wanted) -> _Wish:
        """The same key for the same wishes, in whatever order they are."""
        sets = (wanted.fields, wanted.levels, wanted.countries, wanted.also, wanted.never)
        return cls(wanted, hash_of([*(sorted(part) for part in sets), repr(wanted.own_fields)]))


type _ReadTexts = Callable[[Iterable[FoundJob]], Mapping[Any, str]]


class _Texts:
    """The texts of some jobs, asked for together once one of them is needed."""

    def __init__(self, jobs: Sequence[FoundJob], texts_of: _ReadTexts) -> None:
        self._jobs, self._texts_of = jobs, texts_of
        self._texts: Mapping[Any, str] | None = None

    def of(self, job: FoundJob) -> str:
        """The text of one of them."""
        if job.text or not job.text_hash:
            return job.text
        if self._texts is None:
            self._texts = self._texts_of([job for job in self._jobs if job.text_hash])
        return self._texts.get(job.id, "")

    def facts_of(self, job: FoundJob) -> TextFacts | None:
        """What the text of one of them says, or `None` without a text."""
        if not job.text_hash:
            return None
        if job.is_text_read:
            return job.facts
        if known := _FACTS.get(job.text_hash):
            return known
        # A job that was deleted a moment ago has no text any more, which says nothing.
        text = self.of(job)
        return _FACTS.put(job.text_hash, read_facts(text)) if text else None


class JobJudge:
    """Judges jobs for one person who looks for something."""

    def __init__(self, person: Person, wanted: Wanted) -> None:
        self.wanted = wanted
        self._person = person
        self._wish = _Wish.of(wanted)
        # What the person kept is shown whatever they look for now, with the same number.
        self._any_wish = _Wish.of(
            replace(wanted, levels=frozenset(get_args(JobLevel)), countries=frozenset(), never=())
        )
        self._person_key = hash_of(
            [sorted(person.spoken), person.has_doctorate, list(person.skills)]
        )
        self._career_key = hash_of(person.career.key_of(PROOF_SECTIONS))
        self._reads_texts = has_own_tools(person.skills)

    def judge(self, job: FoundJob) -> Judgment:
        """Whether a job fits, by its list and by its text, as far as it is there."""
        if not (job.text or job.is_text_read):
            job = job.model_copy(update={"text_hash": ""})
        return self._judged(job, self._wish, _Texts((), lambda _jobs: {}))

    @staticmethod
    def _judged(job: FoundJob, wish: _Wish, texts: _Texts) -> Judgment:
        key = (wish.key, *_facts_of(job))
        if (known := _JUDGED.get(key)) is not None:
            return known
        judged = judge(job.as_seen(), wish.wanted)
        if job.text_hash and _depends_on_text(judged):
            says = texts.facts_of(job)
            if says is None:
                return judged
            judged = judge(job.as_seen(says), wish.wanted)
        return _JUDGED.put(key, judged)

    def _said_by(self, job: FoundJob, texts: _Texts) -> _Said:
        key = self._key_of(job)
        if (known := _SAID.get(key)) is not None:
            return known
        person, says = self._person, texts.facts_of(job)
        about = says or NO_TEXT
        notes = notes_on(job.title, about, spoken=person.spoken, has_doctorate=person.has_doctorate)
        own = own_tools_in(texts.of(job), person.skills) if self._reads_texts else ()
        said = _Said(tools_named(job.title, about, person.skills, own), tuple(notes))
        return said if says is None and job.text_hash else _SAID.put(key, said)

    def _key_of(self, job: FoundJob) -> Hashable:
        return (self._person_key, job.title, job.text_hash)

    def _proven(self, tools: Iterable[str]) -> frozenset[str]:
        proven = set()
        for tool in tools:
            key = (self._career_key, tool)
            known = _PROVEN.get(key)
            if known is None:
                known = _PROVEN.put(key, bool(proven_by(self._person.career, [tool])))
            if known:
                proven.add(tool)
        return frozenset(proven)

    def compare(
        self,
        jobs: Sequence[FoundJob],
        texts_of: _ReadTexts,
        *,
        is_kept: Callable[[FoundJob], bool] = lambda _job: False,
    ) -> list[FittingJob]:
        """
        The jobs that fit, and those that the person kept, each with its number. `texts_of`
        gets the texts of jobs, and is only asked for those that have to be read.
        """
        asked = [(job, self._any_wish if is_kept(job) else self._wish) for job in jobs]
        texts = _Texts([job for job in jobs if not job.is_text_read], texts_of)
        shown = [
            (job, judged)
            for job, wish in asked
            if not (judged := self._judged(job, wish, texts)).left_out or wish is self._any_wish
        ]
        texts = _Texts([job for job, _ in shown if not _SAID.get(self._key_of(job))], texts_of)
        return [self._fitting(job, judged, self._said_by(job, texts)) for job, judged in shown]

    def _fitting(self, job: FoundJob, judged: Judgment, said: _Said) -> FittingJob:
        fit = count_fit(judged, said.tools, self._proven(said.tools))
        # "Stage ou alternance" is for two levels: the one that is looked for counts.
        wanted: list[JobLevel] = [one for one in judged.levels if one in self.wanted.levels]
        return FittingJob(job, judged, fit, said.notes, (wanted or judged.levels)[0])
