"""
The jobs that were found for somebody (`foundJobs` in `def-database-structure.md`). They are
public, and nothing in a record is about the person but the decision and the application.

Every change is one write, and changes only what it is about: a look that sees a job again never
takes back what the person decided meanwhile.
"""

from __future__ import annotations

import logging
from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Any, Final

from bson.objectid import ObjectId
from pydantic import ValidationError
from pymongo.errors import BulkWriteError, OperationFailure

from src.db.professional_crud import ProfileItemNotFoundError
from src.utils.found_jobs import Decision, FoundJob, Moment

logger = logging.getLogger(__name__)

NOT_FOUND = "This job is no longer there. Refresh the list."
# What the database answers when a record is there already.
_THERE_ALREADY: Final = 11_000
_WITHOUT_TEXT: Final = {
    field.alias or name: 1 for name, field in FoundJob.model_fields.items() if name != "text"
}


def _read(record: Any) -> FoundJob | None:
    """A stored job; one that cannot be read is left out, and found again by a look."""
    try:
        return FoundJob.model_validate(record)
    except ValidationError:
        logger.warning("A found job of another form was left out.")
        return None


def _change(before: FoundJob, after: FoundJob) -> dict[str, Any]:
    """The update that makes the first record the second one, and touches nothing else."""
    old, new = before.stored(), after.stored()
    changed = {name: value for name, value in new.items() if old.get(name) != value}
    lost = {name: "" for name in old if name not in new}
    parts = {"$set": changed, "$unset": lost}
    return {name: fields for name, fields in parts.items() if fields}


class FoundJobStore:
    """The found jobs of one person."""

    def __init__(self, db: Any, owner_id: Any) -> None:
        self._jobs = db.foundJobs
        self._owner = {"professionalId": owner_id}

    def prepare(self) -> None:
        """Have the database refuse a second record of a job, whoever writes it."""
        try:
            self._jobs.create_index([("professionalId", 1), ("identity", 1)], unique=True)
        except OperationFailure as exc:
            # Somebody who may not create one still has only one look at a time.
            logger.warning("The index of the found jobs was not created: %s", exc)

    def every(self, *, with_texts: bool = False) -> list[FoundJob]:
        """All of them, without their texts unless these are needed."""
        records = self._jobs.find(self._owner, None if with_texts else _WITHOUT_TEXT)
        return [job for job in map(_read, records) if job is not None]

    def companies(self) -> list[str]:
        """The names of the companies of all jobs, as their lists write them."""
        return [name for name in self._jobs.distinct("company", self._owner) if name]

    def texts_of(self, jobs: Iterable[FoundJob]) -> dict[Any, str]:
        """The texts of some jobs, by the IDs of the jobs."""
        ids = [job.id for job in jobs]
        if not ids:
            return {}
        found = self._jobs.find({"_id": {"$in": ids}, **self._owner}, {"text": 1})
        return {record["_id"]: str(record.get("text") or "") for record in found}

    def read(self, job_id: str) -> FoundJob:
        """One job with its text."""
        query = {"_id": ObjectId(job_id), **self._owner} if ObjectId.is_valid(job_id) else None
        record = self._jobs.find_one(query) if query else None
        job = _read(record) if record else None
        if job is None:
            raise ProfileItemNotFoundError(NOT_FOUND)
        return job

    def add(self, jobs: Sequence[FoundJob]) -> list[FoundJob]:
        """Store new jobs, and return them with their IDs. One that is there already stays."""
        added = [job.with_facts().model_copy(update={"id": ObjectId()}) for job in jobs]
        if not added:
            return []
        try:
            self._jobs.insert_many(
                [{**job.stored(), **self._owner} for job in added], ordered=False
            )
        except BulkWriteError as exc:
            problems = (exc.details or {}).get("writeErrors", [])
            if any(problem.get("code") != _THERE_ALREADY for problem in problems):
                raise
        return added

    def change(self, before: FoundJob, after: FoundJob) -> FoundJob:
        """
        Store in one write what is different about a job, a text together with what it says.
        Returns the job as it is stored.
        """
        read = after.with_facts()
        if change := _change(before, read):
            self._jobs.update_one({"_id": before.id, **self._owner}, change)
        return read

    def saw(self, jobs: Collection[FoundJob], now: Moment) -> None:
        """Store that their lists still show these jobs."""
        if jobs:
            ids = [job.id for job in jobs]
            self._jobs.update_many(
                {"_id": {"$in": ids}, **self._owner}, {"$set": {"lastSeenAt": now}}
            )

    def decide(self, job_id: str, decision: Decision) -> FoundJob:
        """Store what the person thinks of a job."""
        job = self.read(job_id)
        self._set(job, {"decision": decision})
        return job.model_copy(update={"decision": decision})

    def link(self, job: FoundJob, application_id: str) -> FoundJob:
        """Store which application a job has."""
        linked = ObjectId(application_id)
        self._set(job, {"applicationId": linked})
        return job.model_copy(update={"application_id": linked})

    def _set(self, job: FoundJob, fields: Mapping[str, Any]) -> None:
        found = self._jobs.update_one({"_id": job.id, **self._owner}, {"$set": dict(fields)})
        if not found.matched_count:
            raise ProfileItemNotFoundError(NOT_FOUND)

    def remove(self, jobs: Iterable[FoundJob]) -> int:
        """Delete jobs, except for those that the person did something with meanwhile."""
        if ids := [job.id for job in jobs]:
            untouched = {"decision": {"$ne": "saved"}, "applicationId": None}
            deleted = self._jobs.delete_many({"_id": {"$in": ids}, **untouched, **self._owner})
            return int(deleted.deleted_count)
        return 0
