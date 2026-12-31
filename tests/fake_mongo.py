"""
In-memory stand-ins for the MongoDB collections the repository touches.

They support exactly the query and update operators the app uses: equality,
`$in`, `$ne`, `$exists` and `$regex` filters (including `section.field` matches on
embedded arrays), a top-level `$or`, `$set` and `$unset` updates of whole fields, and
the replacement of a document that may not be there yet.

`StrictCollection` is closer to the database: it holds only what BSON can hold, with moments
as they come back from there, changes parts of a document and of its lists, creates one with
`upsert`, keeps an index unique, and lets several threads ask at the same time.
"""

from __future__ import annotations

import copy
import re
import threading
from collections.abc import Iterator
from itertools import pairwise
from typing import Any
from unittest.mock import MagicMock

import bson
from bson.objectid import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import BulkWriteError, DuplicateKeyError

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from tests.shared_fixtures import LocalClient, python_skill


def matches_value(actual: Any, expected: Any) -> bool:
    """Compare a field with a filter value (equality or one of the operators above)."""
    if isinstance(expected, dict) and "$exists" in expected:
        return (actual is not None) is expected["$exists"]
    if isinstance(expected, dict) and "$ne" in expected:
        return actual != expected["$ne"]
    if isinstance(expected, dict) and "$in" in expected:
        return actual in expected["$in"]
    if isinstance(expected, dict) and "$regex" in expected:
        return isinstance(actual, str) and re.search(expected["$regex"], actual) is not None
    return actual == expected


def _only_fields(value: Any, paths: list[list[str]]) -> Any:
    """The part of a value that these paths name, in each item of a list."""
    if isinstance(value, list):
        return [_only_fields(item, paths) for item in value if isinstance(item, dict)]
    if not isinstance(value, dict):
        return None
    wanted: dict[str, Any] = {}
    for name in dict.fromkeys(path[0] for path in paths):
        below = [path[1:] for path in paths if path[0] == name]
        if name in value:
            part = value[name] if [] in below else _only_fields(value[name], below)
            if part is not None:
                wanted[name] = part
    return wanted


class FakeCollection:
    """Minimal in-memory MongoDB collection supporting CRUD operators used by tests."""

    def __init__(self, docs: list[dict[str, Any]] | None = None) -> None:
        self.docs: list[dict[str, Any]] = [copy.deepcopy(d) for d in (docs or [])]
        self.find_projections: list[dict[str, Any] | None] = []
        self.writes = 0

    def _matches(self, doc: dict[str, Any], filt: dict[str, Any]) -> bool:
        for key, expected in filt.items():
            if key == "$or":
                if not any(self._matches(doc, branch) for branch in expected):
                    return False
                continue
            if "." in key:
                sec, field = key.split(".", 1)
                arr = doc.get(sec)
                if isinstance(arr, dict):
                    if not matches_value(arr.get(field), expected):
                        return False
                elif not isinstance(arr, list) or not any(
                    isinstance(it, dict) and matches_value(it.get(field), expected)
                    for it in arr
                ):
                    return False
            elif not matches_value(doc.get(key), expected):
                return False
        return True

    def find_one(
        self,
        filt: dict[str, Any] | None = None,
        _projection: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        """Return first matching document copy or None."""
        for doc in self.docs:
            if not filt or self._matches(doc, filt):
                return copy.deepcopy(doc)
        return None

    def find(
        self,
        filt: dict[str, Any] | None = None,
        projection: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        """Return the requested fields of all matching documents (and record the request)."""
        self.find_projections.append(projection)
        fields = [name.split(".") for name in {"_id": 1, **(projection or {})}]
        return [
            copy.deepcopy(_only_fields(d, fields) if projection else d)
            for d in self.docs
            if not filt or self._matches(d, filt)
        ]

    def count_documents(self, filt: dict[str, Any]) -> int:
        """Count matching documents."""
        return len(self.find(filt))

    def distinct(self, key: str, filt: dict[str, Any] | None = None) -> list[Any]:
        """Return distinct top-level `key` values among matching documents."""
        values: list[Any] = []
        for doc in self.docs:
            if (not filt or self._matches(doc, filt)) and doc.get(key) not in values:
                values.append(doc.get(key))
        return values

    def update_one(self, filt: dict[str, Any], update: dict[str, Any]) -> Any:
        """Change the first matching doc; the result says whether there was one."""
        removed, changed = update.get("$unset", {}), update.get("$set", {})
        if both := removed.keys() & changed.keys():
            raise ValueError(f"The database refuses to set and remove the same field: {both}")
        for doc in self.docs:
            if self._matches(doc, filt):
                doc.update(copy.deepcopy(changed))
                for name in removed:
                    doc.pop(name, None)
                self.writes += 1
                return MagicMock(matched_count=1)
        return MagicMock(matched_count=0)

    def replace_one(
        self, filt: dict[str, Any], doc: dict[str, Any], *, upsert: bool = False
    ) -> None:
        """Put a document in place of the first matching one, or add it with `upsert`."""
        self.writes += 1
        for index, stored in enumerate(self.docs):
            if self._matches(stored, filt):
                self.docs[index] = {**copy.deepcopy(doc), "_id": stored["_id"]}
                return
        if upsert:
            self.insert_one(doc)

    def insert_one(self, doc: dict[str, Any]) -> Any:
        """Insert a document copy and return an object with `inserted_id`."""
        stored = copy.deepcopy(doc)
        stored.setdefault("_id", ObjectId())
        self.docs.append(stored)
        return MagicMock(inserted_id=stored["_id"])

    def delete_one(self, filt: dict[str, Any]) -> None:
        """Delete the first matching document."""
        for idx, doc in enumerate(self.docs):
            if self._matches(doc, filt):
                del self.docs[idx]
                return

    def delete_many(self, filt: dict[str, Any]) -> Any:
        """Delete all matching documents and return an object with `deleted_count`."""
        before = len(self.docs)
        self.docs = [doc for doc in self.docs if not self._matches(doc, filt)]
        return MagicMock(deleted_count=before - len(self.docs))


def _values_at(value: Any, path: list[str]) -> Iterator[Any]:
    """What a path leads to, in each item of a list, or at a number in it."""
    if not path:
        yield value
        return
    name, *rest = path
    if isinstance(value, dict) and name in value:
        yield from _values_at(value[name], rest)
    elif isinstance(value, list):
        if name.isdigit():
            yield from _values_at(value[int(name)], rest) if int(name) < len(value) else ()
        else:
            for item in value:
                yield from _values_at(item, path) if isinstance(item, dict) else ()


def _is_match(doc: dict[str, Any], filt: dict[str, Any]) -> bool:
    """Whether a document has what a filter asks for, as the database sees it."""
    for name, expected in filt.items():
        found = list(_values_at(doc, name.split("."))) or [None]
        within = [item for value in found if isinstance(value, list) for item in value]
        is_never = isinstance(expected, dict) and ("$ne" in expected or "$nin" in expected)
        check = all if is_never else any
        if not check(matches_value(value, expected) for value in [*found, *within]):
            return False
    return True


def _put_at(doc: dict[str, Any], name: str, value: Any) -> None:
    *parents, last = name.split(".")
    for parent in parents:
        doc = doc.setdefault(parent, {})
    doc[last] = value


def _is_pulled(item: Any, value: Any) -> bool:
    if isinstance(value, dict) and not any(name.startswith("$") for name in value):
        return _is_match(item, value)
    return matches_value(item, value)


def _changed(doc: dict[str, Any], update: dict[str, Any], *, is_new: bool) -> dict[str, Any]:
    """A document after an update. It fails like the database on what that refuses."""
    known = {"$set", "$unset", "$push", "$pull", "$addToSet", "$setOnInsert"}
    if not update or update.keys() - known:
        raise ValueError(f"The database does not know this update: {update.keys()}")
    paths = sorted(name.split(".") for fields in update.values() for name in fields)
    for one, after in pairwise(paths):
        if after[: len(one)] == one:
            raise ValueError(f"The database refuses to change the same field twice: {one}")
    for kind, fields in update.items():
        for name, value in fields.items():
            held = next(_values_at(doc, name.split(".")), None)
            if kind == "$set" or (kind == "$setOnInsert" and is_new):
                _put_at(doc, name, value)
            elif kind == "$unset" and held is not None:
                *parents, last = name.split(".")
                next(_values_at(doc, parents)).pop(last)
            elif kind == "$pull" and held is not None:
                _put_at(doc, name, [item for item in held if not _is_pulled(item, value)])
            elif kind == "$push":
                _put_at(doc, name, [*(held or []), value])
            elif kind == "$addToSet":
                new = value["$each"] if isinstance(value, dict) and "$each" in value else [value]
                there = held or []
                _put_at(doc, name, [*there, *(v for v in dict.fromkeys(new) if v not in there)])
    return doc


# The database does one thing at a time to a document, whichever thread asks.
_ONE_AT_A_TIME = threading.RLock()


class StrictCollection(FakeCollection):
    """Closer to the database, for records that are changed in parts and by several threads."""

    def __init__(self) -> None:
        super().__init__()
        self.unique: list[tuple[str, ...]] = []

    def _matches(self, doc: dict[str, Any], filt: dict[str, Any]) -> bool:
        return _is_match(doc, filt)

    @staticmethod
    def _as_stored(doc: dict[str, Any]) -> dict[str, Any]:
        stored: dict[str, Any] = bson.decode(bson.encode(doc))
        return stored

    def create_index(self, keys: list[tuple[str, int]], *, unique: bool = False) -> None:
        """Refuse a second document with the same values from now on."""
        if unique and (names := tuple(name for name, _ in keys)) not in self.unique:
            self.unique.append(names)

    def _check_unique(self, doc: dict[str, Any]) -> None:
        for names in (("_id",), *self.unique):
            if any(all(one.get(n) == doc.get(n) for n in names) for one in self.docs):
                raise DuplicateKeyError("The database has this one already.", 11000)

    def find_one(
        self, filt: dict[str, Any] | None = None, projection: dict[str, Any] | None = None
    ) -> dict[str, Any] | None:
        """Return the first matching document or None."""
        with _ONE_AT_A_TIME:
            return super().find_one(filt, projection)

    def find(
        self, filt: dict[str, Any] | None = None, projection: dict[str, Any] | None = None
    ) -> list[dict[str, Any]]:
        """Return the requested fields of all matching documents."""
        with _ONE_AT_A_TIME:
            return super().find(filt, projection)

    def insert_one(self, doc: dict[str, Any]) -> Any:
        """Insert a document, unless there is one like it."""
        with _ONE_AT_A_TIME:
            stored = self._as_stored({"_id": ObjectId(), **doc})
            self._check_unique(stored)
            self.docs.append(stored)
            self.writes += 1
        return MagicMock(inserted_id=stored["_id"])

    def insert_many(self, docs: list[dict[str, Any]], *, ordered: bool = True) -> None:
        """Insert documents; without an order, those that can be, and then tell of the others."""
        problems = []
        for index, doc in enumerate(docs):
            try:
                self.insert_one(doc)
            except DuplicateKeyError as exc:
                problems.append({"index": index, "code": exc.code})
                if ordered:
                    break
        if problems:
            raise BulkWriteError({"writeErrors": problems})

    def _update(self, filt: dict[str, Any], update: dict[str, Any], most: int | None) -> int:
        with _ONE_AT_A_TIME:
            matching = [n for n, doc in enumerate(self.docs) if self._matches(doc, filt)][:most]
            for number in matching:
                changed = _changed(copy.deepcopy(self.docs[number]), update, is_new=False)
                self.docs[number] = self._as_stored(changed)
            self.writes += 1
            return len(matching)

    def update_one(
        self, filt: dict[str, Any], update: dict[str, Any], *, upsert: bool = False
    ) -> Any:
        """Change the first matching document, or create one with `upsert`."""
        with _ONE_AT_A_TIME:
            count = self._update(filt, update, 1)
            if not count and upsert:
                same = {name: value for name, value in filt.items() if not isinstance(value, dict)}
                self.insert_one(_changed(same, update, is_new=True))
        return MagicMock(matched_count=count)

    def update_many(self, filt: dict[str, Any], update: dict[str, Any]) -> Any:
        """Change all matching documents."""
        return MagicMock(matched_count=self._update(filt, update, None))

    def bulk_write(self, requests: list[Any], *, ordered: bool = True) -> None:
        """Replace or create one document after the other, which counts as one write."""
        assert not ordered
        with _ONE_AT_A_TIME:
            for request in requests:
                # pylint: disable-next=protected-access
                there, doc = request._filter, request._doc
                self.docs = [one for one in self.docs if not self._matches(one, there)]
                self.docs.append(self._as_stored({**there, **doc}))
            self.writes += 1

    def delete_many(self, filt: dict[str, Any]) -> Any:
        """Delete all matching documents."""
        with _ONE_AT_A_TIME:
            return super().delete_many(filt)


class FakeDB:  # pylint: disable=too-many-instance-attributes
    """In-memory stand-in for the database, with every collection of the app."""

    def __init__(
        self,
        professionals: list[dict[str, Any]],
        resumes: list[dict[str, Any]] | None = None,
        cover_letters: list[dict[str, Any]] | None = None,
    ) -> None:
        self.professionals = FakeCollection(professionals)
        self.resumes = FakeCollection(resumes)
        self.coverLetters = FakeCollection(  # pylint: disable=invalid-name
            cover_letters
        )
        self.jobPostings = FakeCollection()  # pylint: disable=invalid-name
        self.applications = FakeCollection()
        self.companies = FakeCollection()
        self.jobDigests = StrictCollection()  # pylint: disable=invalid-name
        self.foundJobs = StrictCollection()  # pylint: disable=invalid-name
        self.digestSources = StrictCollection()  # pylint: disable=invalid-name

    def list_collection_names(self) -> list[str]:
        """The names of the collections that hold something."""
        return [name for name, collection in vars(self).items() if collection.docs]

    def get_collection(self, name: str) -> FakeCollection:
        """One of the collections, by its name."""
        collection: FakeCollection = getattr(self, name)
        return collection


def profile_test_client(**sections: Any) -> tuple[TestClient, FakeDB]:
    """
    A FastAPI client over one minimal profile (Ada Lovelace, with a Python
    skill unless `skills` is given) plus the given embedded `sections`.
    """
    profile: dict[str, Any] = {
        "_id": ObjectId(),
        "name": "Ada Lovelace",
        "contact": {"email": "ada@example.com", "website": "", "linkedin": "", "github": ""},
        "metadata": {"profilePicturePath": "", "defaultLanguage": "en"},
        "skills": [python_skill(ObjectId())],
        **sections,
    }
    fake_db = FakeDB(professionals=[profile])
    db_client = DatabaseClient(db=fake_db)
    client = LocalClient(create_app(DocumentStudioService(db_factory=lambda: db_client)))
    return client, fake_db
