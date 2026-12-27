"""
In-memory stand-ins for the MongoDB collections the repository touches.

They support exactly the query and update operators the app uses: equality,
`$in`, `$ne`, `$exists` and `$regex` filters (including `section.field` matches on
embedded arrays), a top-level `$or`, `$set` and `$unset` updates of whole fields, and
the replacement of a document that may not be there yet.
"""

from __future__ import annotations

import copy
import re
from typing import Any
from unittest.mock import MagicMock

from bson.objectid import ObjectId
from fastapi.testclient import TestClient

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


class FakeDB:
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
