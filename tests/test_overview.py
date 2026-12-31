"""What the Main Menu says at a glance: whose turn it is, and when jobs were last looked for."""

from __future__ import annotations

import datetime
import unittest
from typing import Any
from unittest.mock import patch

from bson import ObjectId
from pymongo.errors import ConnectionFailure

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.db.job_digest import LookRecord
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

OWNER, SOMEBODY_ELSE = ObjectId(), ObjectId()
MORNING = datetime.datetime(2026, 12, 30, 8, 15, tzinfo=datetime.UTC)
NOON = datetime.datetime(2026, 12, 30, 12, 0, tzinfo=datetime.UTC)
NOTHING = {"your_turn": 0, "waiting": 0, "last_look_at": ""}


def _steps(*states: str) -> dict[str, Any]:
    return {"statusHistory": [{"stage": "documents", "state": state} for state in states]}


class OverviewTest(unittest.TestCase):
    """The endpoint, with an invented person in a database in memory."""

    def setUp(self) -> None:
        self.db = FakeDB([{"_id": OWNER, "name": "Ada"}])
        self.db_client = DatabaseClient(db=self.db)
        studio = DocumentStudioService(db_factory=lambda: self.db_client)
        self.client = LocalClient(create_app(studio), raise_server_exceptions=False)

    def _overview(self, professional_id: str = "") -> dict[str, Any]:
        params = {"professional_id": professional_id} if professional_id else {}
        answer = self.client.get("/api/overview", params=params)
        self.assertEqual(answer.status_code, 200, answer.text)
        overview: dict[str, Any] = answer.json()
        return overview

    @staticmethod
    def _store(collection: Any, *records: dict[str, Any], owner: Any = OWNER) -> None:
        collection.docs += [{"_id": ObjectId(), "professionalId": owner} | one for one in records]

    def test_counts_by_whose_turn_it_is(self) -> None:
        """The last step decides, also of an application in an older form."""
        self._store(
            self.db.applications,
            _steps("to_do"),
            _steps("waiting", "to_do"),
            _steps("to_do", "waiting"),
            _steps("waitlisted"),
            _steps("waiting", "rejected"),
            {"status": {"stage": "documents", "state": "waiting"}, "appliedAt": MORNING},
        )
        self._store(self.db.applications, _steps("to_do"), owner=str(OWNER))
        overview = self._overview()
        self.assertEqual((overview["your_turn"], overview["waiting"]), (3, 3))

    def test_counts_only_what_belongs_to_the_person(self) -> None:
        """Another career in the same database has numbers of its own."""
        self._store(self.db.applications, _steps("to_do"), owner=SOMEBODY_ELSE)
        self._store(self.db.jobDigests, {"look": {"finishedAt": NOON}}, owner=SOMEBODY_ELSE)
        self.assertEqual(self._overview(), NOTHING)
        self.db.professionals.docs.append({"_id": SOMEBODY_ELSE, "name": "Grace"})
        self.assertEqual(
            self._overview(str(SOMEBODY_ELSE)),
            {"your_turn": 1, "waiting": 0, "last_look_at": NOON.isoformat()},
        )

    def test_says_only_when_a_look_was_done(self) -> None:
        """Nothing before the first one, while one is under way, and after one was stopped."""
        self.assertEqual(self._overview()["last_look_at"], "")
        self._store(self.db.jobDigests, {})
        for look, expected in (
            ({"startedAt": MORNING, "finishedAt": NOON}, NOON.isoformat()),
            ({"startedAt": MORNING, "finishedAt": None}, ""),
            ({"startedAt": MORNING}, ""),
            ({"finishedAt": "yesterday"}, ""),
            ("yesterday", ""),
            (None, ""),
        ):
            with self.subTest(look=look):
                self.db.jobDigests.docs[0]["look"] = look
                self.assertEqual(self._overview()["last_look_at"], expected)

    def test_reads_the_field_that_the_digest_stores(self) -> None:
        """Under another name, the day would be gone from the menu without an error."""
        self.assertIn("finishedAt", {field.alias for field in LookRecord.model_fields.values()})

    def test_returns_and_reads_nothing_else(self) -> None:
        """Postings, answers and the career stay where they are."""
        self._store(self.db.applications, _steps("to_do") | {"posting": {"text": "Only here"}})
        self._store(self.db.jobDigests, {"look": {"finishedAt": NOON, "id": "Only here"}})
        self.db.professionals.docs[0]["summary"] = "Only here"
        people, digests = self.db.professionals, self.db.jobDigests
        with (
            patch.object(people, "find_one", wraps=people.find_one) as person,
            patch.object(digests, "find_one", wraps=digests.find_one) as digest,
        ):
            answer = self.client.get("/api/overview")
        self.assertEqual(set(answer.json()), set(NOTHING))
        self.assertNotIn("Only here", answer.text)
        self.assertEqual(person.call_args.args[1], {"_id": 1})
        self.assertEqual(digest.call_args.args[1], {"look.finishedAt": 1})
        self.assertEqual(
            self.db.applications.find_projections,
            [{"statusHistory": 1, "status": 1, "appliedAt": 1}],
        )
        self.assertEqual(self.db.applications.writes + digests.writes + people.writes, 0)

    def test_is_empty_without_a_profile(self) -> None:
        """A new person sees the menu, too, and an id that is none finds nobody."""
        self._store(self.db.applications, _steps("to_do"))
        self.assertEqual(self._overview("not-an-id"), NOTHING)
        self.assertEqual(self._overview(str(ObjectId())), NOTHING)
        self.db.professionals.docs.clear()
        self.assertEqual(self._overview(), NOTHING)

    def test_a_lost_connection_is_said_without_an_address(self) -> None:
        """The menu leaves the lines out, and no detail of the connection leaves the service."""
        problem = ConnectionFailure("mongodb.example:27017 refused")
        with (
            patch.object(self.db.applications, "find", side_effect=problem),
            self.assertLogs("src.api.app", level="ERROR"),
        ):
            answer = self.client.get("/api/overview")
        self.assertGreaterEqual(answer.status_code, 500)
        self.assertNotIn("mongodb.example", answer.text)

    def test_only_this_computer_is_answered(self) -> None:
        """It sits behind the same guard as every other endpoint."""
        for headers in ({"Host": "evil.example"}, {"Origin": "https://evil.example"}):
            with self.subTest(headers=headers):
                answer = self.client.get("/api/overview", headers=headers)
                self.assertIn(answer.status_code, (400, 403))


if __name__ == "__main__":
    unittest.main()
