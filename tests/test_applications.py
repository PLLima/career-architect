"""Job applications: how a saved document creates one, and what can be changed in it."""

from __future__ import annotations

import datetime
import json
import unittest
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, get_args
from unittest.mock import MagicMock, patch

from bson.objectid import ObjectId

from src.api.app import create_app
from src.api.application_record import record_application
from src.api.application_schemas import (
    AnswerOrigin,
    ApplicationContext,
    Channel,
    PostingBrief,
    PostingInput,
    PostingSource,
    PostingStatus,
)
from src.api.service import DocumentStudioService
from src.db.applications import ApplicationRepository
from src.db.client import DatabaseClient
from src.utils.application_status import (
    ALWAYS_HINT,
    DAY_HINT,
    FUTURE_HINT,
    OFFER_HINT,
    OPEN_STATES,
    PREPARATION_HINT,
    STAGES_HINT,
    STATES,
    TWICE_HINT,
    Stage,
    State,
    check_day,
    check_order,
    check_stage_order,
)
from src.utils.english_texts import BRIEF_PARTS, basis_of
from tests.fake_mongo import FakeCollection, FakeDB
from tests.shared_fixtures import JsonStubAgent, LocalClient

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
        self.assertEqual(list(get_args(Stage)), list(STATES))
        self.assertEqual(list(STATES), list(EXAMPLES["states"]), "in the same order")
        self.assertEqual(set(get_args(State)), {s for states in STATES.values() for s in states})

    def test_both_sides_offer_the_same_choices(self) -> None:
        """How it was found, how it was sent, and the parts of a posting."""
        choices = {
            "source": PostingSource, "postingStatus": PostingStatus,
            "channel": Channel, "origin": AnswerOrigin,
        }  # fmt: skip
        self.assertEqual(
            {name: list(get_args(choice)) for name, choice in choices.items()}, EXAMPLES["choices"]
        )
        self.assertEqual(list(BRIEF_PARTS), EXAMPLES["briefParts"])
        self.assertEqual(list(PostingBrief.model_fields), EXAMPLES["briefParts"])

    def test_the_order_of_days_is_checked_alike(self) -> None:
        """The preparation can be dated later: it is when the app heard of the position."""
        for example in EXAMPLES["orders"]:
            with self.subTest(example["steps"]):
                if "wrong" in example:
                    with self.assertRaisesRegex(ValueError, f"dated {example['after']}. Enter"):
                        check_order(example["steps"])
                else:
                    check_order(example["steps"])

    def test_orders_of_stages_are_checked_alike(self) -> None:
        """Every order has the documents, prepared before they are sent, and ends in an offer."""
        hints = {
            "twice": TWICE_HINT, "missing": ALWAYS_HINT, "preparation": PREPARATION_HINT,
            "offer": OFFER_HINT, "unknown": STAGES_HINT,
        }  # fmt: skip
        for example in EXAMPLES["stageOrders"]:
            with self.subTest(example["stages"]):
                if "error" in example:
                    with self.assertRaisesRegex(ValueError, hints[example["error"]]):
                        check_stage_order(example["stages"])
                else:
                    self.assertEqual(check_stage_order(example["stages"]), example["stages"])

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

    @contextmanager
    def changed_meanwhile(self, **fields: Any) -> Iterator[None]:
        """Another change of the first application is stored right before the next one."""
        update_one = self.db.applications.update_one
        pending = [{**fields, "updatedAt": "later"}]

        def update_after_another(filt: dict[str, Any], update: dict[str, Any]) -> Any:
            if pending:
                self.db.applications.docs[0].update(pending.pop())
            return update_one(filt, update)

        with patch.object(self.db.applications, "update_one", update_after_another):
            yield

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
                    "original_question": "",
                    "original_answer": "",
                }
            ],
        )
        posting = application["posting"]
        self.assertEqual(posting["description"], "Build engines.\n[PDF: posting.pdf]\nPaid.")
        self.assertEqual((application["source"], posting["status"]), (None, "open"))
        for moment in (posting["fetched_at"], application["created_at"], application["updated_at"]):
            self.assertTrue(moment.endswith("+00:00"), moment)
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
        application = self.listed()[0]
        found = (application["source"], application["event_name"])
        self.assertEqual(found, ("event", "Career Fair 2026"))
        self.assertEqual(application["posting"]["status"], "none")
        self.assertFalse({"source", "eventName"} & self.db.jobPostings.docs[0].keys())

    def test_the_save_endpoint_tells_about_the_application(self) -> None:
        """From the published document to the application, through the real endpoint."""
        request: dict[str, Any] = {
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

        request |= {"document_type": "resume", "role": "Data Engineer"}
        request["application"] = {"application_id": application["id"]}
        with patch.object(DocumentStudioService, "get_artifact_pdf_path", return_value="/b.pdf"):
            again = self.client.post("/api/documents/save", json=request).json()
        self.assertEqual(again["application"]["id"], application["id"])
        self.assertEqual(self.listed()[0]["resume_id"], again["record_id"])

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

    def test_a_document_written_for_an_application_joins_it_by_name_or_not(self) -> None:
        """The job title was corrected between the two documents of one run."""
        _, first = self.save_document()
        letter_id, second = self.save_document(
            "cover_letter", role="Data Engineer", context={"application_id": first["id"]}
        )
        self.assertEqual((second["id"], second["is_new"]), (first["id"], False))
        self.assertEqual(len(self.db.jobPostings.docs), 1)
        application = self.listed()[0]
        self.assertEqual(application["cover_letter_id"], letter_id)
        self.assertEqual(application["posting"]["title"], "Engineer", "corrected by hand only")

    def test_an_application_that_cannot_be_joined_is_looked_for_by_name(self) -> None:
        """One that is over, of somebody else, gone, or not an application at all."""
        _, closed = self.save_document(role="Tester")
        self.step(closed["id"], "documents", "rejected")
        _, foreign = self.save_document(role="Analyst")
        self.db.applications.docs[-1]["professionalId"] = ObjectId()
        _, by_name = self.save_document()
        for named in (closed["id"], foreign["id"], str(ObjectId()), "x\0", ""):
            with self.subTest(named):
                _, told = self.save_document(
                    "cover_letter", context={"application_id": named}
                )
                self.assertEqual((told["id"], told["is_new"]), (by_name["id"], False))
        _, told = self.save_document(role="Tester", context={"application_id": closed["id"]})
        self.assertTrue(told["is_new"], "a rejection starts a new application")

    def test_a_document_sent_meanwhile_is_not_replaced(self) -> None:
        """Whether it was sent is looked at together with the change, not before it."""
        sent, first = self.save_document()
        with self.changed_meanwhile(sentDocuments=["resume"]):
            _, second = self.save_document(context={"application_id": first["id"]})
        self.assertFalse(second["is_linked"])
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
        _, told = self.save_document(
            strategy="networking_resume", context={"event_name": "x" * 201}
        )
        self.assertEqual(told, {"problem": "Use at most 200 characters."})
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


class FollowTest(ApplicationsTest):
    """An application for a job that was found, before any document was written for it."""

    def _follow(self, title: str = "Engineer") -> dict[str, Any]:
        posting = PostingInput(
            company="Acme", title=title, country="France", description="You write C++."
        )
        applications = ApplicationRepository(self.db_client, str(self.owner))
        return applications.follow(posting, "job_board").model_dump()

    def test_nothing_was_done_in_a_new_one(self) -> None:
        """It keeps the job posting, and says that the preparation has not begun."""
        new = self._follow()
        [application] = self.listed()
        self.assertEqual(application["id"], new["id"])
        self.assertEqual(application["source"], "job_board")
        self.assertEqual(
            [(step["stage"], step["state"]) for step in application["history"]],
            [("preparation", "to_do")],
        )
        self.assertEqual(application["posting"]["description"], "You write C++.")
        self.assertFalse(application["resume"] or application["cover_letter"])

    def test_the_same_position_gives_the_same_application(self) -> None:
        """As long as it is open: after a refusal, a new job is a new chance."""
        new = self._follow()
        self.assertEqual(self._follow()["id"], new["id"])
        self.assertNotEqual(self._follow("Researcher")["id"], new["id"])
        self.assertEqual(len(self.db.jobPostings.docs), 2)
        self.assertEqual(self.step(new["id"], "documents", "rejected").status_code, 200)
        self.assertNotEqual(self._follow()["id"], new["id"])

    def test_the_first_document_joins_it(self) -> None:
        """The Studio goes on with the application that the digest began."""
        new = self._follow()
        self.save_document()
        [application] = self.listed()
        self.assertEqual(application["id"], new["id"])
        self.assertEqual(application["source"], "job_board")

    def test_stopping_between_the_posting_and_the_application_loses_nothing(self) -> None:
        """Doing it again uses the job posting that is there."""
        with (
            patch.object(self.db.applications, "insert_one", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self._follow()
        self.assertEqual((len(self.db.jobPostings.docs), self.listed()), (1, []))
        self._follow()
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
        self.assertEqual(final["status"], final["history"][-1])

    def test_where_it_stands_comes_with_its_day_and_note(self) -> None:
        """The list is sorted by the day of the last step."""
        self.step(self.app_id, "documents", "waiting", date="2026-12-01", note="By email.")
        expected = {
            "stage": "documents", "state": "waiting", "date": "2026-12-01", "note": "By email.",
        }  # fmt: skip
        self.assertEqual(self.listed()[0]["status"], expected)
        self.client.delete(f"/api/applications/{self.app_id}/status")
        self.assertEqual(self.listed()[0]["status"], self.listed()[0]["history"][0])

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
            {"stage": "offer", "state": "no_answer"},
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

    def test_a_step_before_the_last_one_is_refused(self) -> None:
        """The day of applying can be before the day the app heard of the position."""
        applied = self.step(self.app_id, "documents", "waiting", date="2026-12-01")
        self.assertEqual(applied.status_code, 200, applied.text)
        refused = self.step(self.app_id, "documents", "rejected", date="2026-11-30")
        self.assertEqual(refused.status_code, 422)
        self.assertEqual(
            refused.json()["detail"],
            "The step before is dated 2026-12-01. Enter that day or a later one.",
        )
        self.assertEqual(len(self.listed()[0]["history"]), 2)

    def test_a_change_stored_meanwhile_is_kept(self) -> None:
        """The step is worked out again on what is stored now."""
        with self.changed_meanwhile(notes="Written elsewhere"):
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
            "source": "event",
            "event_name": "Career Fair 2026",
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
                "answered_questions": [
                    answer | {"question": "Why us?", "original_question": "", "original_answer": ""}
                ],
            },
        )
        self.assertEqual((len(saved["history"]), saved["applied_at"]), (2, "2026-12-01"))

    def test_only_an_event_and_something_else_have_a_name(self) -> None:
        """It goes with a source that is none of them."""
        names = {"event_name": "Career Fair 2026", "source_detail": " A poster "}
        for source, *expected in (
            ("job_board", "", ""), ("event", "Career Fair 2026", ""), ("other", "", "A poster"),
        ):  # fmt: skip
            with self.subTest(source):
                details = {"source": source, **names}
                self.client.put(f"/api/applications/{self.app_id}", json=details)
                saved = self.listed()[0]
                found = [saved[name] for name in ("source", *names)]
                self.assertEqual(found, [source, *expected])

    def test_wrong_details_are_refused(self) -> None:
        """Each with a sentence that says what to do."""
        answer = {"question": "", "answer": "Yes"}
        for details, expected in (
            ({"channel": "email"}, "First update the status to say that you applied."),
            ({"sent_documents": ["cover_letter"]}, "Choose the cover letter that you sent."),
            ({"resume_id": str(ObjectId())}, "Choose a resume from the list."),
            ({"cover_letter_id": "nonsense"}, "Choose a cover letter from the list."),
            ({"answered_questions": [answer]}, "Enter the question."),
            ({"notes": "x" * 5_001}, "Use at most 5,000 characters."),
            ({"source": "event", "event_name": "x" * 201}, "Use at most 200 characters."),
            ({"source": "a friend"}, "Input should be"),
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
        self.db.applications.docs[0]["statusHistory"] = "?"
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
        """Its country is one of the list."""
        url = f"/api/applications/{self.app_id}/posting"
        posting = {
            **POSTING, "country": "Allemagne", "external_id": " R-1 ", "status": "closed",
            "description": "Engines",
        }  # fmt: skip
        saved = self.client.put(url, json=posting).json()["posting"]
        self.assertEqual((saved["country"], saved["external_id"]), ("Germany", "R-1"))
        self.assertEqual((saved["description"], saved["status"]), ("Engines", "closed"))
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

    def test_the_standard_form_of_a_posting_can_be_edited(self) -> None:
        """Empty lines and parts are not stored, and a wrong list says what to enter."""
        url = f"/api/applications/{self.app_id}/posting"
        brief = {"summary": [" An  internship. ", ""], "tools": []}
        saved = self.client.put(url, json={**POSTING, "brief": brief}).json()["posting"]["brief"]
        self.assertEqual((saved["summary"], saved["tools"]), (["An internship."], []))
        self.assertEqual(self.db.jobPostings.docs[0]["brief"], {"summary": ["An internship."]})
        for wrong, expected in (
            ({"tools": ["x" * 501]}, "Use at most 500 characters."),
            ({"tools": ["x"] * 41}, "Use at most 40 lines."),
            ({"tools": "Python"}, "Enter this as a list of texts."),
        ):
            with self.subTest(expected):
                refused = self.client.put(url, json={**POSTING, "brief": wrong})
                self.assertEqual(refused.status_code, 422)
                self.assertIn(expected, str(refused.json()["detail"]))
        self.client.put(url, json=POSTING)
        self.assertEqual(self.db.jobPostings.docs[0]["brief"], {"summary": ["An internship."]})
        self.client.put(url, json={**POSTING, "brief": {}})
        for name in ("brief", "briefBasis"):
            self.assertNotIn(name, self.db.jobPostings.docs[0], "absent is what not written means")
        self.db.jobPostings.docs[0]["brief"] = {"tools": "?", "summary": [1, "Kept."], "x": ["y"]}
        self.assertEqual(self.listed()[0]["posting"]["brief"]["summary"], ["Kept."])

    def test_deleting_takes_the_posting_and_leaves_the_documents(self) -> None:
        """Together with postings that a stopped save left behind, but not a new one."""
        # Without a time zone, as the database returns it.
        old = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC).replace(tzinfo=None)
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


class SentTest(ApplicationsTest):
    """What was sent, whatever happens after or before it."""

    def setUp(self) -> None:
        super().setUp()
        self.resume_id, told = self.save_document()
        self.app_id = told["id"]

    def test_what_was_sent_stays_when_documents_are_prepared_again(self) -> None:
        """An employer who asks for another resume still has the first one."""
        self.step(
            self.app_id, "documents", "waiting",
            date="2026-12-01", channel="email", sent_documents=["resume"],
        )  # fmt: skip
        again = self.step(self.app_id, "preparation", "to_do", date="2026-12-10").json()
        sent = ("2026-12-01", "email", ["resume"])
        self.assertEqual((again["applied_at"], again["channel"], again["sent_documents"]), sent)
        kept = self.client.put(
            f"/api/applications/{self.app_id}",
            json={"resume_id": self.resume_id, "sent_documents": ["resume"], "channel": "email"},
        )
        self.assertEqual(kept.status_code, 200, kept.text)
        undone = self.client.delete(f"/api/applications/{self.app_id}/status").json()
        self.assertEqual((undone["applied_at"], undone["channel"], undone["sent_documents"]), sent)

    def test_what_was_sent_goes_with_the_step_that_said_so(self) -> None:
        """Also after a test that came first, where undoing does not lead to the preparation."""
        history = [{"stage": "assessment", "state": "waiting", "date": "2026-11-20"}]
        details = {"resume_id": self.resume_id, "history": history}
        self.client.put(f"/api/applications/{self.app_id}", json=details)
        self.step(self.app_id, "documents", "waiting", channel="mail", sent_documents=["resume"])
        undone = self.client.delete(f"/api/applications/{self.app_id}/status").json()
        self.assertEqual(undone["status"]["stage"], "assessment")
        self.assertEqual((undone["channel"], undone["sent_documents"]), (None, []))


class HistoryTest(ApplicationsTest):
    """The steps of an application, corrected as a whole."""

    def setUp(self) -> None:
        super().setUp()
        self.resume_id, told = self.save_document()
        self.app_id = told["id"]

    def replace(self, *steps: tuple[str, str, str], **details: Any) -> Any:
        """Correct the whole history."""
        history = [{"stage": s, "state": t, "date": d, "note": "Kept."} for s, t, d in steps]
        return self.client.put(
            f"/api/applications/{self.app_id}",
            json={"resume_id": self.resume_id, "history": history, **details},
        )

    def test_the_history_can_be_corrected(self) -> None:
        """Its last step is the status, and the day it was sent is in it too, in one write."""
        self.step(self.app_id, "documents", "waiting", date="2026-12-01", channel="email")
        writes = self.db.applications.writes
        corrected = self.replace(
            ("preparation", "to_do", "2026-12-20"),
            ("documents", "waiting", "2026-11-22"),
            ("assessment", "waiting", ""),
            ("assessment", "rejected", "2026-12-10"),
            channel="email",
        )
        self.assertEqual(corrected.status_code, 200, corrected.text)
        self.assertEqual(self.db.applications.writes, writes + 1)
        saved = self.listed()[0]
        self.assertEqual(
            (saved["status"]["stage"], saved["status"]["state"], len(saved["history"])),
            ("assessment", "rejected", 4),
        )
        self.assertEqual(saved["history"][1]["note"], "Kept.")
        self.assertEqual((saved["applied_at"], saved["channel"]), ("2026-11-22", "email"))

    def test_a_corrected_history_that_never_applied_sent_nothing(self) -> None:
        """Marked as sent by mistake, then as not used."""
        self.step(
            self.app_id, "documents", "waiting",
            date="2026-12-01", channel="email", sent_documents=["resume"],
        )  # fmt: skip
        unused = self.replace(("preparation", "to_do", ""), ("preparation", "withdrawn", "")).json()
        self.assertEqual(
            (unused["applied_at"], unused["channel"], unused["sent_documents"]), ("", None, [])
        )

    def test_a_history_that_cannot_be_is_refused(self) -> None:
        """Nothing is stored."""
        for steps, expected in (
            ([], "at least 1 item"),
            ([("preparation", "withdrawn", "")], "First update the status"),
            ([("offer", "no_answer", "")], "Choose one of the listed statuses."),
            ([("documents", "waiting", "2099-01-01")], "not in the future"),
            (
                [("documents", "waiting", "2026-12-02"), ("documents", "rejected", "2026-12-01")],
                "The step before is dated 2026-12-02.",
            ),
        ):
            with self.subTest(expected):
                refused = self.replace(*steps, channel="email")
                self.assertEqual(refused.status_code, 422)
                self.assertIn(expected, str(refused.json()["detail"]))
        self.assertEqual(len(self.listed()[0]["history"]), 1)


class EnglishTest(ApplicationsTest):
    """The posting in its standard form and the other texts in English."""

    POSTING_TEXT = "Stage de six mois pour développer des moteurs avec Python."
    QUESTION = "Pourquoi voulez-vous ce poste ?"
    ANSWER = "Je construis des moteurs avec une équipe de 4 personnes."

    def setUp(self) -> None:
        super().setUp()
        _, told = self.save_document(
            context={
                "description": self.POSTING_TEXT,
                "company_research": "Acme builds engines for the industry.",
                "answers": [{"question": self.QUESTION, "answer": self.ANSWER}],
            }
        )
        self.url = f"/api/applications/{told['id']}"

    def draft(self, answer: dict[str, Any]) -> tuple[dict[str, Any], JsonStubAgent]:
        """What the service answers when the model gives this."""
        agent = JsonStubAgent(answer)
        with patch("src.utils.structured_llm.AgentFactory.create_agent", return_value=agent):
            response = self.client.post(f"{self.url}/suggestions", json={"provider": "ollama"})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json(), agent

    def test_only_what_is_not_in_english_is_asked_for_and_stored(self) -> None:
        """The original texts stay next to the English ones, and asking again asks nothing."""
        self.assertTrue(self.listed()[0]["needs_english"])
        answer = "I build engines with a team of 4 people."
        draft, agent = self.draft(
            {
                "brief": {"summary": ["A 6-month internship."], "tools": ["Python"]},
                "texts": {"text_1": "Why do you want this position?", "text_2": answer},
            }
        )
        self.assertIn(self.POSTING_TEXT, agent.prompt)
        self.assertNotIn("Acme builds", agent.prompt)
        self.assertEqual(draft["left_out"], [])
        before = self.listed()[0]
        self.assertEqual(before["answered_questions"][0]["answer"], self.ANSWER, "only a draft")

        saved = self.client.put(f"{self.url}/english", json=draft).json()
        self.assertEqual(saved["posting"]["brief"]["summary"], ["A 6-month internship."])
        self.assertEqual(saved["posting"]["description"], self.POSTING_TEXT)
        self.assertEqual(
            saved["answered_questions"],
            [
                {
                    "question": "Why do you want this position?",
                    "answer": answer,
                    "origin": "before_writing",
                    "original_question": self.QUESTION,
                    "original_answer": self.ANSWER,
                }
            ],
        )
        self.assertFalse(saved["needs_english"])
        again, agent = self.draft({})
        self.assertEqual((again["texts"], again["model_used"], agent.calls), ([], "", []))

    def test_notes_about_an_event_have_no_standard_form(self) -> None:
        """A handout answers no posting, so only its other texts are put in English."""
        self.db.jobPostings.docs[0]["status"] = "none"
        _, agent = self.draft({"texts": {}})
        self.assertNotIn(self.POSTING_TEXT, agent.prompt)
        self.assertIn(self.QUESTION, agent.prompt)

    def test_a_text_changed_meanwhile_keeps_its_change(self) -> None:
        """So does a standard form that is there already."""
        self.db.applications.docs[0]["answeredQuestions"][0]["answer"] = "Changed."
        self.db.jobPostings.docs[0]["brief"] = {"summary": ["Mine."]}
        english = {
            "brief": {"summary": ["Another."]},
            "brief_basis": basis_of(self.POSTING_TEXT),
            "texts": [{"original": self.ANSWER, "text": "I build engines."}],
        }
        saved = self.client.put(f"{self.url}/english", json=english).json()
        self.assertEqual(saved["answered_questions"][0]["answer"], "Changed.")
        self.assertEqual(saved["posting"]["brief"]["summary"], ["Mine."])

    def test_stopped_between_the_posting_and_the_texts_it_is_finished_later(self) -> None:
        """The posting is there, and only the texts are asked for again."""
        english = {
            "brief": {"summary": ["An internship."]},
            "brief_basis": basis_of(self.POSTING_TEXT),
            "texts": [{"original": self.QUESTION, "text": "Why?"}],
        }
        with (
            patch.object(self.db.applications, "update_one", side_effect=RuntimeError("power cut")),
            self.assertRaises(RuntimeError),
        ):
            self.client.put(f"{self.url}/english", json=english)
        application = self.listed()[0]
        self.assertEqual(application["posting"]["brief"]["summary"], ["An internship."])
        self.assertTrue(application["needs_english"])
        _, agent = self.draft({"texts": {}})
        self.assertNotIn(self.POSTING_TEXT, agent.prompt)

    def test_an_original_goes_with_a_new_text_in_another_language(self) -> None:
        """A corrected translation keeps it, and an emptied or replaced one omits the key."""
        application = self.db.applications.docs[0]
        for typed, original in (
            ("I met Grace at the forum.", "J'ai rencontré Grace."),
            ("Rappeler Grace au sujet de la date du stage.", ""),
            ("", ""),
        ):
            with self.subTest(typed):
                application |= {
                    "notes": "I met Grace.",
                    "notesOriginal": "J'ai rencontré Grace.",
                    "companyResearchOriginal": "",
                }
                saved = self.client.put(self.url, json={"notes": typed}).json()
                self.assertEqual((saved["notes"], saved["notes_original"]), (typed, original))
                stored = self.db.applications.docs[0]
                self.assertNotIn("companyResearchOriginal", stored)
                if original:
                    self.assertEqual(stored.get("notesOriginal"), original)
                else:
                    self.assertNotIn("notesOriginal", stored)

        # Updating details without originals never writes empty keys to MongoDB.
        self.db.applications.docs[0] |= {
            "companyResearchSummary": "Builds engines.",
            "companyResearchOriginal": "Conçoit des moteurs.",
        }
        cleared = self.client.put(self.url, json={"company_research": ""}).json()
        self.assertEqual(cleared["company_research_original"], "")
        self.assertNotIn("companyResearchOriginal", self.db.applications.docs[0])
        self.assertNotIn("notesOriginal", self.db.applications.docs[0])

    def test_a_model_that_fails_is_reported(self) -> None:
        """Without a posting in its answer there is nothing to store."""
        agent = JsonStubAgent({"brief": {}})
        with patch("src.utils.structured_llm.AgentFactory.create_agent", return_value=agent):
            response = self.client.post(f"{self.url}/suggestions", json={"provider": "ollama"})
        self.assertEqual(response.status_code, 502)
        self.assertIn("empty answer", response.json()["detail"])

    def test_a_form_without_the_text_it_was_written_from_is_refused(self) -> None:
        """Nobody could say later whether it is out of date."""
        brief, basis = {"summary": ["An internship."]}, basis_of(self.POSTING_TEXT)
        for wrong in (
            {"brief": brief},
            {"brief_basis": basis},
            {"brief": brief, "brief_basis": basis[:-1]},
            {"brief": brief, "brief_basis": f"{basis}\n"},
            {"brief": brief, "brief_basis": 1},
            {"brief": brief, "brief_basis": basis, "replaces": "the old one"},
            {"replaces": basis},
        ):
            with self.subTest(wrong):
                refused = self.client.put(f"{self.url}/english", json=wrong)
                self.assertEqual(refused.status_code, 422)
        self.assertNotIn("brief", self.db.jobPostings.docs[0])


if __name__ == "__main__":
    unittest.main()
