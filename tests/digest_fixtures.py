"""Invented employers, their lists and their pages, for the tests of the Job Digest."""

from __future__ import annotations

import threading
from collections.abc import Callable, Mapping
from typing import Any

from bson.objectid import ObjectId

from src.utils.job_sources import Source
from src.utils.narrowed_lists import ANYTHING, Sought
from src.utils.open_jobs import Harvest, OpenJob
from src.utils.running_work import raise_if_stopped
from src.utils.site_answers import NOT_REACHED, UnreadablePageError
from tests.shared_fixtures import python_skill

QUANT_TEXT = (
    "Work on trading strategies with our quantitative researchers. You write Python and C++ and "
    "know probability, statistics and machine learning. "
) * 5
SALES_TEXT = "Look after the customers of our restaurants, and sell more pizza. " * 10


def student(**sections: Any) -> dict[str, Any]:
    """The profile of somebody who studies, and who looks for jobs in software."""
    return {
        "_id": ObjectId(),
        "name": "Ada Lovelace",
        "contact": {"email": "ada@example.com"},
        "metadata": {"defaultLanguage": "en"},
        "skills": [python_skill(ObjectId())],
        "focusAreas": [{"_id": ObjectId(), "title": {"en": "Software Engineering"}}],
        "education": [
            {"degree": {"en": "MSc"}, "timeline": {"startDate": "2025-09", "endDate": "2099-06"}}
        ],
        "languages": [
            {"language": {"en": "French"}, "level": {"en": "Fluent – C1"}},
            {"language": {"en": "German"}, "level": {"en": "Elementary – A2"}},
        ],
        **sections,
    }


def employer(key: str, name: str = "", **known: Any) -> Source:
    """A source with the jobs of one employer."""
    url = f"https://jobs.{key}.example.com/open"
    return Source(key, name or key.title(), url, sectors=("software",), **known)


def opening(title: str, path: str, **said: Any) -> OpenJob:
    """A job in a list; `path` is what its address ends with."""
    places = said.pop("places", ("Paris, France",))
    return OpenJob(title, f"https://jobs.{path}", places=places, **said)


type Listed = Harvest | UnreadablePageError | Callable[[], Harvest]


def harvest(*jobs: OpenJob, total: int = 0, is_whole: bool = True) -> Harvest:
    """The answer of a list."""
    return Harvest(jobs, total or len(jobs), is_whole)


class FakeReader:
    """In the place of a `JobReader`: what each list and each page says, and what was asked."""

    def __init__(
        self,
        lists: Mapping[str, Listed] | None = None,
        pages: Mapping[str, str | OpenJob | Exception | Callable[[], OpenJob]] | None = None,
    ) -> None:
        self.lists, self.pages = dict(lists or {}), dict(pages or {})
        self.asked: list[str] = []
        self.opened: list[str] = []
        # What the last list was asked for.
        self.sought = ANYTHING
        self._lock = threading.Lock()

    def read_list(self, url: str, _system: str = "", sought: Sought = ANYTHING) -> Harvest:
        """What a list says; a site that nobody invented cannot be reached."""
        raise_if_stopped()
        with self._lock:
            self.asked.append(url)
            self.sought = sought
        answer = self.lists.get(url, UnreadablePageError(NOT_REACHED))
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, Harvest) else answer()

    def read_job(self, job: OpenJob) -> OpenJob:
        """A job with what its page says."""
        raise_if_stopped()
        with self._lock:
            self.opened.append(job.url)
        said = self.pages.get(job.url, UnreadablePageError(NOT_REACHED))
        if callable(said):
            return said()
        if isinstance(said, Exception):
            raise said
        if isinstance(said, OpenJob):
            return said
        return OpenJob(**{**vars(job), "text": said})
