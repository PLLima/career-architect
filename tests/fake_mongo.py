"""
In-memory stand-ins for the MongoDB collections the repository touches.

They support exactly the query and update operators the app uses: equality,
`$in`, `$ne` and `$regex` filters (including `section.field` matches on
embedded arrays), a top-level `$or`, and `$set` (plain keys or `section.$` positional replacement),
`$push` and `$pull` updates.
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
    """Compare a field with a filter value (equality, `$in`, `$ne` or `$regex`)."""
    if isinstance(expected, dict) and "$ne" in expected:
        return actual != expected["$ne"]
    if isinstance(expected, dict) and "$in" in expected:
        return actual in expected["$in"]
    if isinstance(expected, dict) and "$regex" in expected:
        return isinstance(actual, str) and re.search(expected["$regex"], actual) is not None
    return actual == expected


class FakeCollection:
    """Minimal in-memory MongoDB collection supporting CRUD operators used by tests."""

    def __init__(self, docs: list[dict[str, Any]] | None = None) -> None:
        self.docs: list[dict[str, Any]] = [copy.deepcopy(d) for d in (docs or [])]
        self.find_projections: list[dict[str, Any] | None] = []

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
        """Return all matching document copies (recording the requested projection)."""
        self.find_projections.append(projection)
        return [
            copy.deepcopy(d)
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

    @staticmethod
    def _apply_set(
        doc: dict[str, Any], filt: dict[str, Any], set_ops: dict[str, Any]
    ) -> None:
        for key, val in set_ops.items():
            if not key.endswith(".$"):
                doc[key] = copy.deepcopy(val)
                continue
            section = key[:-2]
            target_id = filt.get(f"{section}._id")
            arr = doc.get(section, [])
            for idx, item in enumerate(arr):
                if isinstance(item, dict) and matches_value(item.get("_id"), target_id):
                    arr[idx] = copy.deepcopy(val)
                    break

    def update_one(self, filt: dict[str, Any], update: dict[str, Any]) -> None:
        """Apply `$set`, `$push`, and `$pull` updates to the first matching doc."""
        for doc in self.docs:
            if not self._matches(doc, filt):
                continue
            if "$set" in update:
                self._apply_set(doc, filt, update["$set"])
            for key, val in update.get("$push", {}).items():
                doc.setdefault(key, []).append(copy.deepcopy(val))
            for key, crit in update.get("$pull", {}).items():
                id_crit = crit.get("_id")
                doc[key] = [
                    item
                    for item in doc.get(key, [])
                    if not (
                        isinstance(item, dict) and matches_value(item.get("_id"), id_crit)
                    )
                ]
            return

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
    """In-memory MongoDB database container for `professionals`, `resumes`, `coverLetters`."""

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
