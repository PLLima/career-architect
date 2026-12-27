"""Every record of the database at one moment, and a database in memory made of such records."""

from __future__ import annotations

import copy
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from functools import cached_property
from typing import Any

from scripts.database_update.structure import STRUCTURE
from src.db.application_records import read_records
from src.utils.entry_refs import ENTRY_NAMES
from src.utils.kept_entries import saved_entries

type Records = dict[str, list[dict[str, Any]]]


def read_everything(database: Any) -> Records:
    """Every record of every collection, also of one that the structure does not know."""
    names = dict.fromkeys([*STRUCTURE, *sorted(database.list_collection_names())])
    return {name: list(database.get_collection(name).find()) for name in names}


class Snapshot:
    """The records as they were read, and how they belong together."""

    def __init__(self, records: Records) -> None:
        self.records = records

    def _by_id(self, collection: str) -> dict[str, dict[str, Any]]:
        return {str(record.get("_id")): record for record in self.records[collection]}

    @cached_property
    def _profiles(self) -> dict[str, dict[str, Any]]:
        return self._by_id("professionals")

    @cached_property
    def _postings(self) -> dict[str, dict[str, Any]]:
        return self._by_id("jobPostings")

    @cached_property
    def _applications(self) -> dict[str, list[dict[str, Any]]]:
        found: dict[str, list[dict[str, Any]]] = {}
        for application in self.records["applications"]:
            found.setdefault(str(application.get("jobPostingId")), []).append(application)
        return found

    def profile_of(self, record: Mapping[str, Any]) -> dict[str, Any] | None:
        """The person whose record this is."""
        return self._profiles.get(str(record.get("professionalId")))

    def posting_of(self, application: Mapping[str, Any]) -> dict[str, Any] | None:
        """The job posting that an application answers."""
        return self._postings.get(str(application.get("jobPostingId")))

    def applications_of(self, posting: Mapping[str, Any]) -> list[dict[str, Any]]:
        """The applications that answer a job posting."""
        return self._applications.get(str(posting.get("_id")), [])

    @cached_property
    def deleted_entries(self) -> dict[str, set[str]]:
        """The entries that a resume names and the Career Database no longer has, by section."""
        found: dict[str, set[str]] = {section: set() for section in ENTRY_NAMES}
        for resume in self.records["resumes"]:
            profile = self.profile_of(resume)
            if profile is None:
                continue
            for entry in saved_entries(resume, profile):
                stored = {str(one.get("_id")) for one in read_records(profile.get(entry.section))}
                if entry.section in found and entry.entry_id not in stored:
                    found[entry.section].add(entry.entry_id)
        return found


def _values_at(record: Any, path: list[str]) -> list[Any]:
    """What is at a path, also inside the items of a list."""
    if not path:
        return [record]
    if isinstance(record, list):
        return [value for item in record for value in _values_at(item, path)]
    if isinstance(record, Mapping) and path[0] in record:
        return _values_at(record[path[0]], path[1:])
    return []


def _fits(values: list[Any], wanted: Any) -> bool:
    if isinstance(wanted, Mapping) and "$in" in wanted:
        return any(value in wanted["$in"] for value in values or [None])
    if isinstance(wanted, Mapping) and "$regex" in wanted:
        return any(isinstance(text, str) and re.search(wanted["$regex"], text) for text in values)
    if isinstance(wanted, Mapping) and "$exists" in wanted:
        return bool(values) is wanted["$exists"]
    return wanted in (values or [None])


def _matches(record: Mapping[str, Any], query: Mapping[str, Any]) -> bool:
    return all(
        any(_matches(record, one) for one in wanted)
        if name == "$or"
        else _fits(_values_at(record, name.split(".")), wanted)
        for name, wanted in query.items()
    )


@dataclass(frozen=True)
class WriteResult:
    """Whether a write found the record that it asked for."""

    matched_count: int


class MemoryCollection:
    """The part of a collection that the app reads and this update writes."""

    def __init__(self, records: Iterable[Mapping[str, Any]]) -> None:
        self._records = [copy.deepcopy(dict(record)) for record in records]

    def find(
        self, query: Mapping[str, Any] | None = None, _projection: Any = None
    ) -> list[dict[str, Any]]:
        """Copies of the records that a query asks for, with all their fields."""
        return copy.deepcopy([record for record in self._records if _matches(record, query or {})])

    def find_one(
        self, query: Mapping[str, Any] | None = None, _projection: Any = None
    ) -> dict[str, Any] | None:
        """The first of them, if there is any."""
        return next(iter(self.find(query)), None)

    def distinct(self, name: str, query: Mapping[str, Any]) -> list[Any]:
        """The values of a field in the records that a query asks for."""
        return [record.get(name) for record in self.find(query)]

    def count_documents(self, query: Mapping[str, Any]) -> int:
        """How many records a query asks for."""
        return len(self.find(query))

    def update_one(self, query: Mapping[str, Any], update: Mapping[str, Any]) -> WriteResult:
        """Change the first record that a query asks for."""
        for record in self._records:
            if _matches(record, query):
                record.update(copy.deepcopy(dict(update.get("$set", {}))))
                for name in update.get("$unset", {}):
                    record.pop(name, None)
                return WriteResult(1)
        return WriteResult(0)


class MemoryDatabase:
    """A database made of records, which nothing outside of this process sees."""

    def __init__(self, records: Records) -> None:
        self._collections = {name: MemoryCollection(found) for name, found in records.items()}

    def __getattr__(self, name: str) -> MemoryCollection:
        return self.get_collection(name)

    def get_collection(self, name: str) -> MemoryCollection:
        """One of its collections; the database makes one that it does not have, too."""
        return self._collections.setdefault(name, MemoryCollection([]))

    def list_collection_names(self) -> list[str]:
        """The names of its collections."""
        return list(self._collections)
