"""
How well an application fits as long as no model has compared it: the number of the Job Digest,
with the same rules and the same fields that the person looks for. It is worked out whenever the
applications are read, and never stored.
"""

from __future__ import annotations

from collections.abc import Mapping
from functools import cached_property
from typing import Any

from src.api.digest_wishes import settings_now, wanted_by
from src.api.fit_view import FirstFit, fit_parts
from src.db.job_digest import DigestStore
from src.utils.digest_fit import JobJudge
from src.utils.digest_person import read_person
from src.utils.local_time import local_now


class FirstFits:
    """Works out the fits of one person. What they look for is only read when one is needed."""

    def __init__(self, db: Any, profile: Mapping[str, Any]) -> None:
        self._db = db
        self._profile = profile

    @cached_property
    def _judge(self) -> JobJudge:
        today = local_now().date()
        person = read_person(self._profile, today.strftime("%Y-%m"))
        stored = DigestStore(self._db, self._profile["_id"]).settings()
        return JobJudge(person, wanted_by(person, settings_now(person, stored), today))

    def of(self, title: str, text: str) -> FirstFit | None:
        """The fit of a position with this posting, or `None` when nothing can be counted."""
        if not text.strip():
            return None
        seen = self._judge.look_at(title, text)
        if all(part.percent is None for part in seen.fit.parts):
            return None
        return FirstFit(
            score=seen.fit.score,
            level=seen.fit.level,
            parts=fit_parts(seen.fit),
            notes=list(seen.notes),
        )
