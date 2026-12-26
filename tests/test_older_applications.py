"""Applications stored by an older version: they are read, and get their new form when changed."""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import patch

from src.db.application_records import read_applied_at, read_history
from tests.test_applications import ApplicationsTest

SENT = {"stage": "documents", "state": "waiting", "date": "2026-12-01", "note": "By email."}
PREPARED = {"stage": "preparation", "state": "to_do", "date": "2026-11-30", "note": ""}
TESTED = {"stage": "assessment", "state": "to_do", "note": "90 minutes"}


class OlderHistoryTest(unittest.TestCase):
    """What an older record says outside of its steps is a step, too."""

    def test_every_shape_has_its_steps(self) -> None:
        """Nothing that is known gets lost, and nothing else is added."""
        sent = {"stage": "documents", "state": "waiting", "date": "2026-12-01", "note": ""}
        rejected = {"stage": "documents", "state": "rejected"}
        for shape, record, expected in (
            ("v2.5.0", {"status": {}, "statusHistory": [PREPARED, SENT]}, [PREPARED, SENT]),
            ("new", {"statusHistory": [PREPARED]}, [PREPARED]),
            ("only a status", {"status": rejected}, [{**rejected, "note": ""}]),
            (
                "a status that waits since a day",
                {"status": {"stage": "documents", "state": "waiting"}, "appliedAt": "2026-12-01"},
                [sent],
            ),
            (
                "a status after a day",
                {"status": rejected, "statusHistory": [], "appliedAt": "2026-12-01"},
                [sent, {**rejected, "note": ""}],
            ),
            ("only a day", {"status": "?", "appliedAt": "2026-12-01"}, [sent]),
            (
                "a day that is not in its step",
                {
                    "statusHistory": [PREPARED, {"stage": "documents", "state": "waiting"}, TESTED],
                    "appliedAt": "2026-12-01",
                },
                [PREPARED, {k: v for k, v in sent.items() if k != "note"}, TESTED],
            ),
            ("a day in both", {"statusHistory": [SENT], "appliedAt": "2026-10-01"}, [SENT]),
            ("a day without its step", {"statusHistory": [TESTED], "appliedAt": "x"}, [TESTED]),
            ("nothing that can be read", {"status": {"state": "?"}, "statusHistory": "?"}, []),
        ):
            with self.subTest(shape):
                self.assertEqual(read_history(record), expected)

    def test_the_day_it_was_sent_is_the_one_of_the_first_step_that_says_so(self) -> None:
        """A second document sent later does not move it."""
        later = {**SENT, "date": "2026-12-20"}
        self.assertEqual(read_applied_at([PREPARED, SENT, TESTED, later]), "2026-12-01")
        self.assertEqual(read_applied_at([PREPARED, TESTED]), "")


class OlderApplicationTest(ApplicationsTest):
    """One application of v2.5.0, as it is in the database."""

    def setUp(self) -> None:
        super().setUp()
        self.resume_id, told = self.save_document()
        self.app_id = told["id"]
        self.url = f"/api/applications/{self.app_id}"
        self.stored = self.db.applications.docs[0]
        self.stored |= {
            "status": {"stage": "documents", "state": "waiting"},
            "statusHistory": [PREPARED, SENT],
            "appliedAt": "2026-12-01",
            "channel": "email",
            "sentDocuments": ["resume"],
        }
        del self.stored["source"], self.stored["eventName"]
        self.posting = self.db.jobPostings.docs[0]
        self.posting |= {"source": "event", "eventName": "Career Fair 2026"}

    def change(self, kind: str) -> Any:
        """One of the ways to change an application."""
        if kind == "status":
            return self.step(self.app_id, "assessment", "to_do")
        if kind == "undo":
            return self.client.delete(f"{self.url}/status")
        if kind == "english":
            return self.client.put(f"{self.url}/english", json={})
        details = {
            "resume_id": self.resume_id, "notes": "Bob.",
            "source": "event", "event_name": "Career Fair 2026",
        }  # fmt: skip
        return self.client.put(self.url, json=details)

    def test_it_is_read_without_being_changed(self) -> None:
        """Opening the list writes nothing."""
        application = self.listed()[0]
        self.assertEqual(application["status"], SENT)
        self.assertEqual(application["applied_at"], "2026-12-01")
        found = (application["source"], application["event_name"])
        self.assertEqual(found, ("event", "Career Fair 2026"))
        self.assertEqual(self.db.applications.writes, 0)

    def test_every_change_stores_its_new_form_in_one_write(self) -> None:
        """Nothing is left that could say something else than the steps."""
        older = dict(self.stored)
        for kind, stands in (
            ("status", "assessment"), ("undo", "preparation"),
            ("english", "documents"), ("details", "documents"),
        ):  # fmt: skip
            with self.subTest(kind):
                self.db.applications.docs[0] = dict(older)
                writes = self.db.applications.writes
                response = self.change(kind)
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["status"]["stage"], stands)
                self.assertEqual(self.db.applications.writes, writes + 1)
                stored = self.db.applications.docs[0]
                self.assertFalse({"status", "appliedAt"} & stored.keys())
                found = (stored["source"], stored["eventName"])
                self.assertEqual(found, ("event", "Career Fair 2026"))
                self.assertEqual(self.listed()[0], response.json())

    def test_what_the_application_says_is_what_counts(self) -> None:
        """How it was found can be corrected and cleared, whatever its posting still says."""
        self.client.put(self.url, json={"resume_id": self.resume_id, "source": "referral"})
        self.assertEqual(self.listed()[0]["source"], "referral")
        self.client.put(self.url, json={"resume_id": self.resume_id})
        self.assertEqual((self.listed()[0]["source"], self.listed()[0]["event_name"]), (None, ""))
        self.assertEqual(self.posting["source"], "event", "older postings stay as they are")

    def test_correcting_its_posting_keeps_how_it_was_found(self) -> None:
        """The form of the posting does not know about it any more."""
        posting = {"company": "Acme", "title": "Data Engineer", "country": "France"}
        saved = self.client.put(f"{self.url}/posting", json=posting).json()
        self.assertEqual((saved["posting"]["title"], saved["source"]), ("Data Engineer", "event"))
        self.assertNotIn("source", saved["posting"])

    def test_an_application_without_its_posting_can_be_changed(self) -> None:
        """How it was found is not known then."""
        self.db.jobPostings.docs.clear()
        changed = self.change("status").json()
        self.assertEqual((changed["source"], changed["event_name"]), (None, ""))

    def test_a_record_without_steps_keeps_what_it_says(self) -> None:
        """Its status would be gone with the old fields if it did not become a step first."""
        del self.stored["statusHistory"]
        self.stored["status"] = {"stage": "interview", "state": "waiting"}
        before = self.listed()[0]
        self.assertEqual(before["status"]["stage"], "interview")
        response = self.change("details").json()
        self.assertEqual((response["history"], response["notes"]), (before["history"], "Bob."))
        self.assertEqual(response["applied_at"], "2026-12-01")
        self.change("status")
        stages = [step["stage"] for step in self.listed()[0]["history"]]
        self.assertEqual(stages, ["documents", "interview", "assessment"])

    def test_a_change_that_was_stopped_leaves_the_old_form_whole(self) -> None:
        """And the next one completes it."""
        before = self.listed()[0]
        with (
            patch.object(self.db.applications, "update_one", side_effect=RuntimeError("power cut")),
            self.assertRaises(RuntimeError),
        ):
            self.change("status")
        self.assertEqual(self.listed()[0], before)
        self.assertEqual(self.change("status").status_code, 200)

    def test_a_document_joins_an_open_one_and_not_a_closed_one(self) -> None:
        """Whether it is open is read from the same place."""
        _, told = self.save_document("cover_letter")
        self.assertEqual((told["id"], told["is_new"]), (self.app_id, False))
        self.db.applications.docs[0]["statusHistory"].append(
            {"stage": "documents", "state": "rejected", "note": ""}
        )
        self.assertTrue(self.save_document("cover_letter")[1]["is_new"])

    def test_its_documents_say_where_it_stands(self) -> None:
        """Also for a record that has only its status."""
        for history in ([PREPARED, SENT], None):
            with self.subTest(history):
                self.stored["statusHistory"] = history
                documents = self.client.get("/api/profile/documents").json()
                self.assertEqual(
                    documents["resumes"][0]["applications"],
                    [{"id": self.app_id, "stage": "documents", "state": "waiting"}],
                )


if __name__ == "__main__":
    unittest.main()
