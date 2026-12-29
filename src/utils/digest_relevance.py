"""Which of the found jobs concern the person now, and which nobody needs any more."""

from __future__ import annotations

import datetime
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Final

from src.utils.digest_fit import JobJudge
from src.utils.found_jobs import FoundJob
from src.utils.latex_formatting import nfkd_key

# How long a job that is closed, not wanted or from a copied page stays after it was last seen.
FORGOTTEN_AFTER: Final = datetime.timedelta(days=60)
# What stands before the name of the site of a copied page, among the sources of a job.
COPIED: Final = "copied:"


@dataclass(frozen=True)
class Followed:
    """The positions that are in Applications already."""

    ids: frozenset[str] = frozenset()
    # Those in which something can still happen.
    open_ids: frozenset[str] = frozenset()
    # By company and job title, however they were typed.
    by_name: Mapping[tuple[str, str], str] = field(default_factory=dict)

    @staticmethod
    def key_of(company: str, title: str) -> tuple[str, str]:
        """The same for one position."""
        return nfkd_key(company), nfkd_key(title)

    def application_of(self, job: FoundJob) -> str | None:
        """The application of a job: the one that it was added to, or one of the same name."""
        linked = str(job.application_id or "")
        if linked in self.ids:
            return linked
        return self.by_name.get(self.key_of(job.company, job.title)) if job.company else None

    def joined_by(self, job: FoundJob) -> str | None:
        """
        The application that somebody who applies for a job goes on with: the one that it was
        added to, or an open one of the same name. One that is over says nothing about a new job.
        """
        there = self.application_of(job)
        is_linked = there is not None and there == str(job.application_id)
        return there if is_linked or there in self.open_ids else None


@dataclass(frozen=True)
class Relevance:
    """What decides whether a job is shown."""

    judge: JobJudge
    # The keys of the sources that are on.
    sources: frozenset[str]
    followed: Followed

    def is_kept(self, job: FoundJob) -> bool:
        """Whether the person did something with a job, which stays whatever they look for."""
        return job.decision == "saved" or self.followed.application_of(job) is not None

    def is_looked_at(self, job: FoundJob) -> bool:
        """Whether a job is from a source that is on, or from a page that was copied."""
        return any(key in self.sources or key.startswith(COPIED) for key in job.sources)

    def forgotten(self, jobs: Iterable[FoundJob], now: datetime.datetime) -> list[FoundJob]:
        """The jobs that nobody needs any more."""
        limit = now - FORGOTTEN_AFTER
        old = (job for job in jobs if max(job.last_seen_at, job.closed_at or limit) <= limit)
        return [job for job in old if not self.is_kept(job) and self._is_over(job, now)]

    def _is_over(self, job: FoundJob, now: datetime.datetime) -> bool:
        is_wanted = self.is_looked_at(job) and not self.judge.judge(job).left_out
        # No list says when a job of a copied page closes.
        is_copied = bool(job.sources) and all(key.startswith(COPIED) for key in job.sources)
        is_closed = job.is_closed(now.date().isoformat())
        return is_closed or is_copied or job.decision == "dismissed" or not is_wanted
