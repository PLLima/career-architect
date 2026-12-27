"""Applications that go another way than most: a test first, checks, or a waiting list."""

from __future__ import annotations

import datetime
import threading
import time
from typing import Any
from unittest.mock import patch

from bson.objectid import ObjectId

from src.utils.application_status import ALWAYS_HINT, STAGES_HINT
from tests.test_applications import ApplicationsTest

CLERK: dict[str, Any] = {"company": "City Hall", "title": "Clerk", "country": "France"}
EXAM: dict[str, Any] = {
    "stage": "assessment", "state": "to_do", "date": "2026-12-01", "note": "Room 4.",
}  # fmt: skip
TEST_FIRST = ["assessment", "preparation", "documents", "interview", "offer"]


class StageOrderTest(ApplicationsTest):
    """The order of the stages at one employer."""

    def setUp(self) -> None:
        super().setUp()
        self.resume_id, told = self.save_document()
        self.app_id = told["id"]

    def put(self, stages: Any) -> Any:
        """Choose an order."""
        return self.client.put(f"/api/applications/{self.app_id}/stages", json={"stages": stages})

    def test_an_order_is_chosen_and_given_up(self) -> None:
        """An application starts with the usual one, which is empty."""
        self.assertEqual(self.listed()[0]["stage_order"], [])
        writes = self.db.applications.writes
        chosen = self.put(TEST_FIRST)
        self.assertEqual(chosen.status_code, 200, chosen.text)
        self.assertEqual(chosen.json()["stage_order"], TEST_FIRST)
        self.assertEqual(self.db.applications.writes, writes + 1)
        self.step(self.app_id, "documents", "waiting")
        self.assertEqual(self.listed()[0]["stage_order"], TEST_FIRST, "a step does not change it")
        self.assertEqual(self.put([]).json()["stage_order"], [])

    def test_an_order_that_cannot_be_is_refused(self) -> None:
        """With one sentence that says what to do, and nothing is stored."""
        self.put(TEST_FIRST)
        for stages, hint in (
            (["interview", "offer"], ALWAYS_HINT),
            (["hired"], STAGES_HINT),
            ("offer", STAGES_HINT),
            ([{"stage": "offer"}], STAGES_HINT),
            (None, STAGES_HINT),
        ):
            with self.subTest(stages):
                refused = self.put(stages)
                self.assertEqual(refused.status_code, 422)
                self.assertEqual([error["msg"] for error in refused.json()["detail"]], [hint])
        self.assertEqual(self.listed()[0]["stage_order"], TEST_FIRST)

    def test_a_stored_order_that_cannot_be_is_the_usual_one(self) -> None:
        """Changed by hand, it does not keep the list from opening."""
        for wrong in (["offer", "documents"], "offer", {"a": 1}, None):
            with self.subTest(wrong):
                self.db.applications.docs[0]["stageOrder"] = wrong
                self.assertEqual(self.listed()[0]["stage_order"], [])

    def test_an_order_chosen_while_a_step_is_stored_keeps_both(self) -> None:
        """The order is worked out again on what is stored now."""
        with self.changed_meanwhile(notes="Written elsewhere"):
            self.assertEqual(self.put(TEST_FIRST).status_code, 200)
        application = self.listed()[0]
        self.assertEqual(application["stage_order"], TEST_FIRST)
        self.assertEqual(application["notes"], "Written elsewhere")


class OtherStagesTest(ApplicationsTest):
    """What the usual order does not have."""

    def test_checks_can_follow_an_accepted_offer(self) -> None:
        """An offer that depends on a visa is not the end of it."""
        _, told = self.save_document()
        for stage, state in (("offer", "accepted"), ("checks", "waiting"), ("offer", "accepted")):
            stepped = self.step(told["id"], stage, state)
            self.assertEqual(stepped.status_code, 200, stepped.text)
        self.assertEqual(len(self.listed()[0]["history"]), 4)
        refused = self.step(told["id"], "checks", "accepted")
        self.assertEqual(refused.status_code, 422)

    def test_a_waiting_list_keeps_an_application_open(self) -> None:
        """So the letter for the same position joins it, and only an offer is never waitlisted."""
        _, first = self.save_document()
        for stage in ("documents", "assessment", "interview", "checks"):
            with self.subTest(stage):
                self.assertEqual(self.step(first["id"], stage, "waitlisted").status_code, 200)
        _, second = self.save_document("cover_letter")
        self.assertEqual((second["id"], second["is_new"]), (first["id"], False))
        for stage in ("preparation", "offer"):
            with self.subTest(stage):
                self.assertEqual(self.step(first["id"], stage, "waitlisted").status_code, 422)


class TrackingTest(ApplicationsTest):
    """A position is followed before any document is written for it."""

    def track(self, step: dict[str, Any] | None = None, **changes: Any) -> Any:
        """Follow the position of a clerk, with the given changes to what is known about it."""
        request: dict[str, Any] = {"step": step or EXAM}
        for name in changes.keys() & {"source", "event_name"}:
            request[name] = changes.pop(name)
        return self.client.post("/api/applications", json=request | {"posting": CLERK | changes})

    def stored(self) -> tuple[int, int]:
        """How many postings and applications there are."""
        return len(self.db.jobPostings.docs), len(self.db.applications.docs)

    def test_an_exam_that_comes_first(self) -> None:
        """Everything that is entered is there, and nothing is said to be sent."""
        response = self.track(external_id="C-7", source="event", event_name="Open day")
        self.assertEqual(response.status_code, 200, response.text)
        application = response.json()
        self.assertEqual(self.listed(), [application])
        self.assertEqual((application["status"], application["history"]), (EXAM, [EXAM]))
        self.assertEqual((application["source"], application["event_name"]), ("event", "Open day"))
        posting = application["posting"]
        self.assertEqual((posting["external_id"], posting["status"]), ("C-7", "unknown"))
        self.assertEqual((application["applied_at"], application["sent_documents"]), ("", []))
        self.assertIsNone(application["resume_id"])
        self.assertFalse(application["needs_english"])

    def test_what_cannot_be_is_refused(self) -> None:
        """With a sentence that says what to enter, and nothing is stored."""
        for step, changes, expected in (
            (None, {"company": " "}, "Enter the company."),
            (None, {"country": "Atlantis"}, "Choose a country from the list."),
            (None, {"source": "event", "event_name": "x" * 201}, "Use at most 200 characters."),
            ({**EXAM, "state": "accepted"}, {}, "Choose one of the listed statuses."),
            ({**EXAM, "date": "2099-01-01"}, {}, "Enter a day that is not in the future."),
        ):
            with self.subTest(expected):
                refused = self.track(step, **changes)
                self.assertEqual(refused.status_code, 422)
                self.assertIn(expected, str(refused.json()["detail"]))
        self.assertEqual(self.stored(), (0, 0))

    def test_a_position_is_not_followed_twice(self) -> None:
        """However its names are typed. Once it is over, it can be tried again."""
        first = self.track().json()
        refused = self.track(company="CITY HALL", country="FR")
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(
            refused.json()["detail"], "You already have an open application for this position."
        )
        self.assertEqual(self.stored(), (1, 1))
        self.step(first["id"], "assessment", "rejected")
        self.assertEqual(self.track().status_code, 200)
        self.assertEqual(self.stored(), (2, 2))

    def test_stopped_after_the_posting_it_is_done_again_as_a_whole(self) -> None:
        """The posting left behind is used, with what is entered now, and is no longer old."""
        with (
            patch.object(self.db.applications, "insert_one", side_effect=RuntimeError("power cut")),
            self.assertRaises(RuntimeError),
        ):
            self.track(description="An exam.")
        self.assertEqual((self.stored(), self.listed()), ((1, 0), []))
        left = self.db.jobPostings.docs[0]
        left["fetchedAt"] = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC)
        left["brief"] = {"summary": ["Another exam."]}
        again = self.track(description="An exam in May.").json()
        self.assertEqual(again["posting"]["description"], "An exam in May.")
        self.assertNotIn("brief", left, "what is entered now has none")
        self.assertEqual(self.stored(), (1, 1))
        _, other = self.save_document()
        self.client.delete(f"/api/applications/{other['id']}")
        self.assertEqual([app["posting"]["company"] for app in self.listed()], ["City Hall"])

    def test_done_again_after_its_answer_got_lost_nothing_is_twice(self) -> None:
        """Also when it was over at once, where being open does not tell that it is there."""
        failed = {**EXAM, "state": "rejected"}
        first = self.track(failed, source="referral").json()
        self.assertNotIn("brief", self.db.jobPostings.docs[0])
        self.assertEqual(self.track(failed, source="referral").json(), first)
        # Up to v2.5.0, a standard form that was not written yet was stored as empty.
        self.db.jobPostings.docs[0]["brief"] = None
        self.assertEqual(self.track(failed, source="referral").json(), first)
        self.assertEqual(self.stored(), (1, 1))
        # Anything else is another attempt, and so is the same one once it was changed.
        self.assertNotEqual(self.track(failed, external_id="C-8").json()["id"], first["id"])
        self.client.put(f"/api/applications/{first['id']}", json={"notes": "In May."})
        self.assertNotEqual(self.track(failed, source="referral").json()["id"], first["id"])
        self.assertEqual(self.stored(), (3, 3))

    def test_two_requests_at_the_same_time_create_one(self) -> None:
        """Such as a button that was selected twice."""
        insert_one = self.db.jobPostings.insert_one

        def insert_slowly(posting: dict[str, Any]) -> Any:
            time.sleep(0.05)
            return insert_one(posting)

        answers: list[int] = []
        with patch.object(self.db.jobPostings, "insert_one", insert_slowly):
            threads = [
                threading.Thread(target=lambda: answers.append(self.track().status_code))
                for _ in range(3)
            ]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(30)
        self.assertEqual(sorted(answers), [200, 409, 409])
        self.assertEqual(self.stored(), (1, 1))

    def test_a_document_written_later_joins_it(self) -> None:
        """The exam stays, the posting gets its text, and what is sent is sent after it."""
        app_id = self.track(source="job_board").json()["id"]
        position = {"company": "City Hall", "role": "Clerk"}
        resume_id, told = self.save_document(**position, context={"description": "Keep files."})
        self.assertEqual((told["id"], told["is_new"]), (app_id, False))
        self.step(app_id, "preparation", "to_do", date="2026-11-30")
        sent = {"date": "2026-12-05", "channel": "mail", "sent_documents": ["resume"]}
        self.assertEqual(self.step(app_id, "documents", "waiting", **sent).status_code, 200)
        self.save_document("cover_letter", **position, context={"description": "Another text."})
        application = self.listed()[0]
        self.assertEqual(application["posting"]["description"], "Keep files.")
        self.assertEqual(application["resume_id"], resume_id)
        self.assertEqual(application["source"], "job_board")
        what_was_sent = [application[key] for key in ("applied_at", "channel", "sent_documents")]
        self.assertEqual(what_was_sent, ["2026-12-05", "mail", ["resume"]])
        stages = [step["stage"] for step in application["history"]]
        self.assertEqual(stages, ["assessment", "preparation", "documents"])

    def test_notes_about_an_event_are_not_the_text_of_a_posting(self) -> None:
        """A handout for the same position joins without them."""
        self.track()
        self.save_document(
            company="City Hall", role="Clerk", strategy="networking_resume",
            context={"description": "Stand 12", "event_name": "Career Fair"},
        )  # fmt: skip
        self.assertEqual(self.listed()[0]["posting"]["description"], "")

    def test_stopped_between_the_text_and_the_document_it_is_finished_later(self) -> None:
        """The document is saved, and saving it again links it."""
        self.track()
        position: dict[str, Any] = {"company": "City Hall", "role": "Clerk"}
        position["context"] = {"description": "Keep files."}
        resume_id = self.new_record("resume")
        with (
            patch.object(self.db.applications, "update_one", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.save_document(record_id=resume_id, **position)
        self.assertIsNone(self.listed()[0]["resume_id"])
        self.save_document(record_id=resume_id, **position)
        application = self.listed()[0]
        self.assertEqual(application["resume_id"], resume_id)
        self.assertEqual(application["posting"]["description"], "Keep files.")

    def test_a_position_of_somebody_else_is_not_in_the_way(self) -> None:
        """Every query asks for the owner."""
        self.track()
        self.db.applications.docs[0]["professionalId"] = other = ObjectId()
        self.db.jobPostings.docs[0]["professionalId"] = other
        self.assertEqual(self.track().status_code, 200)
        self.assertEqual((len(self.listed()), self.stored()), (1, (2, 2)))
