"""Job applications: how a saved document creates one, and what can be changed in it."""

from __future__ import annotations

import datetime
import json
import unittest
from pathlib import Path
from typing import Any, get_args
from unittest.mock import MagicMock, patch

from bson.objectid import ObjectId

from src.api.app import create_app
from src.api.application_record import record_application
from src.api.application_schemas import ApplicationContext
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.utils.application_status import (
    DAY_HINT,
    FUTURE_HINT,
    OPEN_STATES,
    STATES,
    Stage,
    State,
    check_day,
)
from tests.fake_mongo import FakeCollection, FakeDB
from tests.shared_fixtures import LocalClient

EXAMPLES = json.loads(
    (Path(__file__).parent / "application_examples.json").read_text(encoding="utf-8")
)
POSTING = {"company": "Acme", "title": "Engineer", "country": "France"}


class StatusRulesTest(unittest.TestCase):
    """The service and the interface know the same statuses and days."""

    def test_both_sides_offer_the_same_statuses(self) -> None:
        """A status the interface offers is one that the service stores."""
        known = {stage: list(states) for stage, states in STATES.items()}
        self.assertEqual(known, EXAMPLES["states"])
        self.assertEqual(sorted(OPEN_STATES), sorted(EXAMPLES["openStates"]))
        self.assertEqual(set(get_args(Stage)), set(STATES))
        self.assertEqual(set(get_args(State)), {s for states in STATES.values() for s in states})

    def test_days_are_checked_alike(self) -> None:
        """A day is one that exists and has come."""
        today = datetime.date.fromisoformat(EXAMPLES["today"])
        hints = {"form": DAY_HINT, "future": FUTURE_HINT}
        for example in EXAMPLES["days"]:
            with self.subTest(example["typed"]):
                if "error" in example:
                    with self.assertRaisesRegex(ValueError, hints[example["error"]]):
                        check_day(example["typed"], today)
                else:
                    self.assertEqual(check_day(example["typed"], today), example["stored"])


class ApplicationsTest(unittest.TestCase):
    """The applications of Ada Lovelace, over an in-memory database."""

    def setUp(self) -> None:
        self.owner = ObjectId()
        self.db = FakeDB(professionals=[{"_id": self.owner, "name": "Ada Lovelace"}])
        self.db_client = DatabaseClient(db=self.db)
        service = DocumentStudioService(db_factory=lambda: self.db_client)
        self.client = LocalClient(create_app(service))

    def save_document(self, kind: str = "resume", **changes: Any) -> tuple[str, dict[str, Any]]:
        """Save a document as the Studio does; its ID and what is told about its application."""
        strategy = changes.pop("strategy", "targeted_resume")
        record_id = changes.pop("record_id", None) or self.new_record(kind, strategy)
        position = {
            "company": "Acme", "role": "Engineer", "country": "France", **changes
        }  # fmt: skip
        context = ApplicationContext(**position.pop("context", {}))
        application, problem = record_application(
            self.db_client,
            professional_id=self.owner,
            document_type=kind,
            strategy=strategy,
            record_id=record_id,
            context=context,
            **position,
        )
        told = application.model_dump() if application else {}
        return record_id, {**told, "problem": problem}

    def new_record(self, kind: str, strategy: str = "targeted_resume") -> str:
        """A saved document."""
        record = {
            "professionalId": self.owner,
            "metadata": {
                "templateUsed": "cover_letter" if kind == "cover_letter" else strategy,
                "targetCompany": "Acme",
                "generatedAt": "2026-12-20T10:00:00+00:00",
            },
            "finalOutput": {"rawLatexCode": "x", "pdfUrl": "https://cdn.example/a.pdf"},
        }
        collection = self.db.coverLetters if kind == "cover_letter" else self.db.resumes
        return str(collection.insert_one(record).inserted_id)

    def listed(self) -> list[dict[str, Any]]:
        """What the Applications view gets."""
        response = self.client.get("/api/applications")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["applications"]

    def step(self, application_id: str, stage: str, state: str, **more: Any) -> Any:
        """Take the next step."""
        return self.client.post(
            f"/api/applications/{application_id}/status",
            json={"stage": stage, "state": state, **more},
        )


class RecordingTest(ApplicationsTest):
    """Saving a document creates its application, and the next one joins it."""

    def test_the_first_document_brings_everything_the_studio_knows(self) -> None:
        """The posting keeps its text, and the application the research and the answers."""
        resume_id, told = self.save_document(
            context={
                "description": "Build engines.\n[PDF: posting.pdf]\nPaid.",
                "company_research": "Acme makes engines.",
                "answers": [{"question": "Preferred Start Date", "answer": "July 2027"}],
            }
        )
        self.assertTrue(told["is_new"])
        application = self.listed()[0]
        self.assertEqual(application["id"], told["id"])
        self.assertEqual(application["status"]["stage"], "preparation")
        self.assertEqual(application["resume_id"], resume_id)
        self.assertEqual(application["resume"]["template_used"], "targeted_resume")
        self.assertTrue(application["resume"]["has_latex"])
        self.assertIsNone(application["cover_letter_id"])
        self.assertEqual(application["applied_at"], "", "nothing was sent yet")
        self.assertEqual(application["company_research"], "Acme makes engines.")
        self.assertEqual(
            application["answered_questions"],
            [
                {
                    "question": "Preferred Start Date",
                    "answer": "July 2027",
                    "origin": "before_writing",
                }
            ],
        )
        posting = application["posting"]
        self.assertEqual(posting["description"], "Build engines.\n[PDF: posting.pdf]\nPaid.")
        self.assertEqual((posting["source"], posting["status"]), (None, "open"))
        self.assertTrue(posting["fetched_at"].endswith("+00:00"))
        self.assertEqual(self.db.jobPostings.docs[0]["professionalId"], self.owner)

    def test_a_letter_written_later_joins_the_resume(self) -> None:
        """However the position was typed; what is known already stays."""
        resume_id, first = self.save_document(
            context={
                "company_research": "Acme makes engines.",
                "answers": [{"question": "Start", "answer": "July"}],
            }
        )
        letter_id, second = self.save_document(
            "cover_letter",
            company="ACMÉ",
            role="engineer",
            country="FR",
            context={
                "company_research": "Something else.",
                "answers": [
                    {"question": "Start", "answer": "July"},
                    {"question": "Why Acme?", "answer": "Engines."},
                ],
            },
        )
        self.assertEqual((second["id"], second["is_new"]), (first["id"], False))
        application = self.listed()[0]
        self.assertEqual(
            (application["resume_id"], application["cover_letter_id"]), (resume_id, letter_id)
        )
        self.assertEqual(application["company_research"], "Acme makes engines.")
        self.assertEqual(len(application["answered_questions"]), 2)
        self.assertEqual(len(self.db.jobPostings.docs), 1)

    def test_a_handout_is_an_application_met_at_an_event(self) -> None:
        """The event takes the place of the source, and there is no posting to be open."""
        self.save_document(
            strategy="networking_resume",
            context={"event_name": "Career Fair 2026", "description": "https://fair.example"},
        )
        posting = self.listed()[0]["posting"]
        self.assertEqual((posting["source"], posting["event_name"]), ("event", "Career Fair 2026"))
        self.assertEqual(posting["status"], "unknown")

    def test_the_save_endpoint_tells_about_the_application(self) -> None:
        """From the published document to the application, through the real endpoint."""
        request = {
            "document_type": "cover_letter",
            "strategy": "targeted_resume",
            "role": "Engineer",
            "company": "Acme",
            "country": "France",
            "latex_code": "x",
            "artifact_id": "a1",
            "upload_to_cloudinary": False,
            "application": {"description": "Build engines."},
        }
        with patch.object(DocumentStudioService, "get_artifact_pdf_path", return_value="/a.pdf"):
            told = self.client.post("/api/documents/save", json=request).json()
        self.assertEqual(told["application_problem"], "")
        application = self.listed()[0]
        self.assertEqual(told["application"]["id"], application["id"])
        self.assertEqual(application["cover_letter_id"], told["record_id"])
        self.assertEqual(application["cover_letter"]["template_used"], "cover_letter")
        self.assertEqual(application["posting"]["description"], "Build engines.")

    def test_baseline_cvs_answer_no_position(self) -> None:
        """Neither does a document without a company."""
        self.assertEqual(self.save_document(strategy="master_cv")[1], {"problem": ""})
        self.assertEqual(self.save_document(company="unknown-company")[1], {"problem": ""})
        self.assertEqual(self.listed(), [])

    def test_saving_again_changes_nothing(self) -> None:
        """Also once the application is over."""
        resume_id, first = self.save_document()
        self.step(first["id"], "preparation", "withdrawn")
        _, again = self.save_document(record_id=resume_id)
        self.assertEqual((again["id"], again["is_new"]), (first["id"], False))
        self.assertEqual(len(self.listed()), 1)

    def test_what_was_sent_is_not_replaced(self) -> None:
        """A resume written after applying is saved, but it is not the one they have."""
        sent, first = self.save_document()
        self.step(first["id"], "documents", "waiting", sent_documents=["resume"])
        _, second = self.save_document()
        self.assertEqual((second["id"], second["is_linked"]), (first["id"], False))
        self.assertEqual(self.listed()[0]["resume_id"], sent)

    def test_a_closed_application_is_not_joined(self) -> None:
        """Applying again next year is another application, with its own posting."""
        _, first = self.save_document()
        self.step(first["id"], "documents", "rejected")
        _, second = self.save_document()
        self.assertTrue(second["is_new"])
        self.assertEqual(len(self.listed()), 2)
        self.assertEqual(len(self.db.jobPostings.docs), 2)

    def test_the_document_is_saved_even_when_its_application_is_not(self) -> None:
        """The reason is told, in words that people understand."""
        _, told = self.save_document(role="")
        self.assertEqual(told, {"problem": "Enter the job title."})
        with (
            patch.object(FakeCollection, "insert_one", side_effect=RuntimeError("secret detail")),
            self.assertLogs("src.api.application_record", "WARNING"),
        ):
            _, told = self.save_document(record_id=str(ObjectId()))
        self.assertEqual(told, {"problem": "The database could not store it."})

    def test_stopping_between_the_posting_and_the_application_loses_nothing(self) -> None:
        """The posting stays unseen, and saving again uses it."""
        with (
            patch.object(self.db.applications, "insert_one", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.save_document(record_id=str(ObjectId()))
        self.assertEqual((len(self.db.jobPostings.docs), self.listed()), (1, []))
        self.save_document()
        self.assertEqual((len(self.db.jobPostings.docs), len(self.listed())), (1, 1))


class ChangingTest(ApplicationsTest):
    """What can be done with an application."""

    def setUp(self) -> None:
        super().setUp()
        self.resume_id, told = self.save_document()
        self.app_id = told["id"]

    def test_the_steps_of_an_application(self) -> None:
        """The day, the way and the documents are stored with the first one."""
        response = self.step(
            self.app_id, "documents", "waiting",
            date="2026-12-01", channel="email", sent_documents=["cover_letter", "resume"],
        )  # fmt: skip
        self.assertEqual(response.status_code, 200, response.text)
        applied = response.json()
        self.assertEqual((applied["applied_at"], applied["channel"]), ("2026-12-01", "email"))
        self.assertEqual(applied["sent_documents"], ["resume"], "there is no letter to send")
        self.step(self.app_id, "assessment", "to_do", date="2026-12-05", note="90 minutes")
        final = self.step(self.app_id, "assessment", "rejected").json()
        self.assertEqual(final["applied_at"], "2026-12-01")
        self.assertEqual(
            [(step["stage"], step["state"], step["date"]) for step in final["history"]][1:],
            [
                ("documents", "waiting", "2026-12-01"),
                ("assessment", "to_do", "2026-12-05"),
                ("assessment", "rejected", ""),
            ],
        )
        self.assertEqual(final["history"][2]["note"], "90 minutes")
        self.assertEqual(final["status"]["state"], "rejected")

    def test_a_step_is_one_write(self) -> None:
        """The status never says something else than the history."""
        before = self.db.applications.writes
        self.step(self.app_id, "documents", "waiting", date="2026-12-01")
        self.assertEqual(self.db.applications.writes, before + 1)

    def test_a_step_can_be_undone(self) -> None:
        """Back to the start, nothing says any more that it was sent."""
        self.step(self.app_id, "documents", "waiting", date="2026-12-01", channel="email")
        self.step(self.app_id, "documents", "rejected")
        url = f"/api/applications/{self.app_id}/status"
        undone = self.client.delete(url).json()
        self.assertEqual(
            (undone["status"]["state"], undone["applied_at"]), ("waiting", "2026-12-01")
        )
        undone = self.client.delete(url).json()
        self.assertEqual(undone["status"]["stage"], "preparation")
        self.assertEqual((undone["applied_at"], undone["channel"]), ("", None))
        refused = self.client.delete(url)
        self.assertEqual(refused.status_code, 422)
        self.assertEqual(refused.json()["detail"], "There is no step to undo.")

    def test_a_status_that_cannot_be_is_refused(self) -> None:
        """Nothing is stored."""
        for wrong in (
            {"stage": "assessment", "state": "accepted"},
            {"stage": "documents", "state": "to_do"},
            {"stage": "hired", "state": "waiting"},
            {"stage": "documents", "state": "waiting", "date": "2999-01-01"},
            {"stage": "documents", "state": "waiting", "date": "2026-02-30"},
            {"stage": "documents", "state": "waiting", "note": "x" * 5_001},
            {"stage": "documents", "state": "waiting", "channel": "pigeon"},
        ):
            with self.subTest(wrong):
                response = self.client.post(f"/api/applications/{self.app_id}/status", json=wrong)
                self.assertEqual(response.status_code, 422)
        self.assertEqual(len(self.listed()[0]["history"]), 1)

    def test_a_change_stored_meanwhile_is_kept(self) -> None:
        """The step is worked out again on what is stored now."""
        update_one = self.db.applications.update_one
        pending = [{"notes": "Written elsewhere", "updatedAt": "later"}]

        def update_after_another(filt: dict[str, Any], update: dict[str, Any]) -> Any:
            if pending:
                self.db.applications.docs[0].update(pending.pop())
            return update_one(filt, update)

        with patch.object(self.db.applications, "update_one", update_after_another):
            self.assertEqual(self.step(self.app_id, "documents", "waiting").status_code, 200)
        self.assertEqual(self.listed()[0]["notes"], "Written elsewhere")
        with patch.object(
            self.db.applications, "update_one", return_value=MagicMock(matched_count=0)
        ):
            self.assertEqual(self.step(self.app_id, "documents", "rejected").status_code, 503)

    def test_the_details_are_replaced_as_a_whole(self) -> None:
        """A document can be chosen again, and questions of the form are added."""
        letter = self.new_record("cover_letter")
        self.step(self.app_id, "documents", "waiting", date="2026-12-01")
        answer = {"question": " Why us? ", "answer": "Engines.", "origin": "application_form"}
        details = {
            "resume_id": self.resume_id,
            "cover_letter_id": letter,
            "sent_documents": ["cover_letter", "resume"],
            "channel": "online_form",
            "applied_at": "2026-12-02",
            "company_research": "Acme.",
            "answered_questions": [answer],
            "notes": "Ask Bob.",
        }
        response = self.client.put(f"/api/applications/{self.app_id}", json=details)
        self.assertEqual(response.status_code, 200, response.text)
        saved = self.listed()[0]
        self.assertEqual(
            {key: saved[key] for key in details},
            {
                **details,
                "sent_documents": ["resume", "cover_letter"],
                "answered_questions": [{**answer, "question": "Why us?"}],
            },
        )

    def test_wrong_details_are_refused(self) -> None:
        """Each with a sentence that says what to do."""
        answer = {"question": "", "answer": "Yes"}
        for details, expected in (
            ({"applied_at": "2026-12-01"}, "First update the status to say that you applied."),
            ({"sent_documents": ["cover_letter"]}, "Choose the cover letter that you sent."),
            ({"resume_id": str(ObjectId())}, "Choose a resume from the list."),
            ({"cover_letter_id": "nonsense"}, "Choose a cover letter from the list."),
            ({"answered_questions": [answer]}, "Enter the question."),
            ({"notes": "x" * 5_001}, "Use at most 5,000 characters."),
        ):
            with self.subTest(expected):
                response = self.client.put(f"/api/applications/{self.app_id}", json=details)
                self.assertEqual(response.status_code, 422)
                self.assertIn(expected, str(response.json()["detail"]))
        self.assertEqual(self.listed()[0]["resume_id"], self.resume_id)

    def test_saved_documents_say_where_their_applications_stand(self) -> None:
        """One without an application says so, and a broken one is left out."""
        self.step(self.app_id, "documents", "waiting")
        self.new_record("cover_letter")
        documents = self.client.get("/api/profile/documents").json()
        self.assertEqual(
            documents["resumes"][0]["applications"],
            [{"id": self.app_id, "stage": "documents", "state": "waiting"}],
        )
        self.assertEqual(documents["cover_letters"][0]["applications"], [])
        self.db.applications.docs[0]["status"] = "?"
        documents = self.client.get("/api/profile/documents").json()
        self.assertEqual(documents["resumes"][0]["applications"], [])

    def test_a_deleted_document_is_told_apart_from_none(self) -> None:
        """The application keeps saying that there was a resume, also when it is edited."""
        self.db.resumes.docs.clear()
        application = self.listed()[0]
        self.assertEqual(
            (application["resume_id"], application["resume"]), (self.resume_id, None)
        )
        response = self.client.put(
            f"/api/applications/{self.app_id}", json={"resume_id": self.resume_id, "notes": "Sent."}
        )
        self.assertEqual(response.json()["resume_id"], self.resume_id)

    def test_the_posting_is_corrected_on_its_own(self) -> None:
        """Its country is one of the list, and only an event has a name."""
        url = f"/api/applications/{self.app_id}/posting"
        posting = {
            **POSTING, "country": "Allemagne", "source": "job_board", "event_name": "Fair",
            "external_id": " R-1 ", "status": "closed", "description": "Engines",
        }  # fmt: skip
        saved = self.client.put(url, json=posting).json()["posting"]
        self.assertEqual((saved["country"], saved["external_id"]), ("Germany", "R-1"))
        self.assertEqual((saved["event_name"], saved["status"]), ("", "closed"))
        for wrong, expected in (
            ({"country": "Atlantis"}, "Choose a country from the list."),
            ({"country": ""}, "Choose a country from the list."),
            ({"company": " "}, "Enter the company."),
            ({"title": "x" * 201}, "Use at most 200 characters."),
        ):
            with self.subTest(expected):
                response = self.client.put(url, json={**POSTING, **wrong})
                self.assertEqual(response.status_code, 422)
                self.assertIn(expected, str(response.json()["detail"]))

    def test_deleting_takes_the_posting_and_leaves_the_documents(self) -> None:
        """Together with postings that a stopped save left behind, but not a new one."""
        old = datetime.datetime(2026, 1, 1)  # noqa: DTZ001 - as the database returns it
        new = datetime.datetime.now(datetime.UTC)
        for fetched_at in (old, new):
            self.db.jobPostings.insert_one({"professionalId": self.owner, "fetchedAt": fetched_at})
        self.assertEqual(self.client.delete(f"/api/applications/{self.app_id}").status_code, 200)
        self.assertEqual(self.listed(), [])
        self.assertEqual([doc["fetchedAt"] for doc in self.db.jobPostings.docs], [new])
        self.assertEqual(len(self.db.resumes.docs), 1)
        for gone in (self.app_id, "nonsense"):
            response = self.client.delete(f"/api/applications/{gone}")
            self.assertEqual(response.status_code, 404)
            self.assertIn("no longer there", response.json()["detail"])

    def test_the_applications_of_somebody_else_stay_out_of_reach(self) -> None:
        """Every query asks for the owner."""
        self.db.applications.docs[0]["professionalId"] = ObjectId()
        self.assertEqual(self.listed(), [])
        self.assertEqual(self.step(self.app_id, "documents", "waiting").status_code, 404)

    def test_what_cannot_be_read_does_not_hide_the_rest(self) -> None:
        """A record changed by hand still opens."""
        self.db.applications.docs[0].update(
            status="?", statusHistory=None, answeredQuestions=[None, {}], jobPostingId=None
        )
        application = self.listed()[0]
        self.assertEqual((application["status"]["stage"], application["history"]), ("", []))
        self.assertEqual(application["posting"]["company"], "")

    def test_without_a_profile_there_is_nothing(self) -> None:
        """The same answer as the rest of the Career Database."""
        self.db.professionals.docs.clear()
        self.assertEqual(self.client.get("/api/applications").status_code, 404)

    def test_the_menu_knows_how_many_there_are(self) -> None:
        """Next to the numbers of the other sections."""
        self.assertEqual(self.client.get("/api/profile").json()["counts"]["applications"], 1)


if __name__ == "__main__":
    unittest.main()
