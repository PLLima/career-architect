"""The questions before writing suggest what was answered before, where it can still be true."""

from __future__ import annotations

import datetime
import unittest
from typing import Any
from unittest.mock import patch

from bson.objectid import ObjectId

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.db.earlier_answers import read_earlier_answers
from src.utils.clarification_detector import ClarificationQuestion, contract_kind
from src.utils.earlier_answers import (
    AskedPosition,
    EarlierAnswer,
    is_ahead,
    suggest_answers,
)
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import LocalClient

PERSON = ObjectId()
TODAY = datetime.date(2026, 12, 27)
START = "Preferred Start Date"
DURATION = "Target Duration"
MOTIVATION = "Personal Motivation & Focus"
PERMIT = "Work Authorization / Relocation"
QUESTIONS = [
    ClarificationQuestion(id=name, label=label, question=f"{label}?", suggested_default=known)
    for name, label, known in (
        ("preferred_start_date", START, "July or August 2027"),
        ("preferred_duration", DURATION, ""),
        ("role_motivation", MOTIVATION, ""),
        ("relocation_or_authorization", PERMIT, ""),
    )
]
INTERNSHIP = "An internship on simulators. The dates and duration are flexible."


def position(
    company: str = "Example Robotics", title: str = "Software Intern",
    country: str = "Canada", description: str = INTERNSHIP,
) -> AskedPosition:  # fmt: skip
    """Where Ada applies."""
    return AskedPosition.of(company, title, country, description)


def answered(question: str, answer: str, where: AskedPosition | None = None) -> EarlierAnswer:
    """What Ada said on December 1."""
    return EarlierAnswer(question, answer, where or position(), datetime.date(2026, 12, 1))


def suggestions(now: AskedPosition, *earlier: EarlierAnswer) -> dict[str, str]:
    """What the questions suggest that has a source."""
    return {
        question.label: question.suggested_default
        for question in suggest_answers(QUESTIONS, now, earlier, TODAY)
        if question.suggestion_source
    }


class SuggestedAnswersTest(unittest.TestCase):
    """Which earlier answers fit another position."""

    def test_the_last_answer_is_suggested_with_its_source(self) -> None:
        """In the words of the person, and only for what was asked."""
        earlier = [
            answered(START, "October 2027", position("Later Labs")),
            answered(START, "September 2027"),
            answered("Expected salary", "1500 euros"),
        ]
        found = suggest_answers(QUESTIONS, position("Third Lab"), earlier, TODAY)
        self.assertEqual([question.id for question in found], [q.id for q in QUESTIONS])
        self.assertEqual(found[0].suggested_default, "October 2027")
        self.assertEqual(
            found[0].suggestion_source,
            "Suggested from your answer for Software Intern at Later Labs on December 1, 2026.",
        )
        self.assertEqual(found[1:], QUESTIONS[1:])
        # A second document for the same position says what the first one said.
        self.assertEqual(
            suggestions(position("EXAMPLE  Robotics"), *earlier), {START: "September 2027"}
        )
        self.assertIn(
            "for a position at Example", answered(START, "", position(title="")).source
        )

    def test_a_start_that_has_passed_is_not_suggested(self) -> None:
        """The older answer is, when it is still ahead, or else what the profile says."""
        now = position("Third Lab")
        passed = answered(START, "September 2026")
        self.assertEqual(suggestions(now, passed), {})
        kept = suggest_answers(QUESTIONS, now, [passed], TODAY)[0]
        self.assertEqual(kept.suggested_default, "July or August 2027")
        ahead = answered(START, "January 2027")
        self.assertEqual(suggestions(now, passed, ahead), {START: "January 2027"})

    def test_how_people_write_a_start(self) -> None:
        """In three languages, with one month or two, and without what cannot be read."""
        june = datetime.date(2027, 6, 15)
        for answer, expected in (
            ("July 2027", True), ("July or August 2027", True), ("Jul/Aug 2027", True),
            ("mi-juillet 2027", True), ("août 2027", True), ("agosto de 2027", True),
            ("dezembro 2027", True), ("1 July 2027", True), ("2027-07", True),
            ("2027-07-15", True), ("early 2028", True), ("01/02/2028", True),
            ("June 2027", False), ("May or July 2027", False), ("mai 2027", False),
            ("2027-06", False), ("2027-05-01", False), ("fevereiro de 2027", False),
            ("December 2026 or July 2027", False), ("July 2026", False),
            ("January 2028 or December 2027", False),
            # Nobody can say whether these have passed.
            ("July", False), ("immediately", False), ("summer 2027", False),
            ("07/2027", False), ("", False),
        ):  # fmt: skip
            with self.subTest(answer):
                self.assertEqual(is_ahead(answer, june), expected)
        starts = (
            "January", "février", "março", "avr", "abril", "maio", "juin", "juillet", "ago",
            "setembro", "out", "nov", "déc",
        )  # fmt: skip
        months = (1, 2, 3, 4, 4, 5, 6, 7, 8, 9, 10, 11, 12)
        for name, month in zip(starts, months, strict=True):
            with self.subTest(name):
                self.assertTrue(is_ahead(f"{name} 2027", datetime.date(2027, 1, 1)) or month == 1)
                self.assertFalse(is_ahead(f"{name} 2027", datetime.date(2027, month, 1)))

    def test_dates_and_lengths_are_for_one_kind_of_contract(self) -> None:
        """An internship, an apprenticeship, a fixed term and a permanent job differ."""
        kinds = {
            "internship": position(description="Stage de fin d'études."),
            "apprenticeship": position(title="Alternance Data", description=""),
            "fixed_term": position(title="Engineer (CDD)", description=""),
            "permanent": position(title="Engineer", description="A full-time position."),
        }
        for kind, now in kinds.items():
            self.assertEqual(now.contract, kind)
            for other, before in kinds.items():
                with self.subTest(now=kind, before=other):
                    said = {START: "September 2027", DURATION: "6 months"}
                    earlier = [answered(*item, before) for item in said.items()]
                    self.assertEqual(suggestions(now, *earlier), said if kind == other else {})

    def test_the_kind_of_a_contract_is_the_first_one_named(self) -> None:
        """The title says it before the posting does."""
        for title, description, kind in (
            ("Data Intern", "An apprenticeship is possible, too.", "internship"),
            ("Data Engineer", "Apprenticeship of one year.", "apprenticeship"),
            ("Data Engineer", "A fixed-term contract at an early-stage company.", "fixed_term"),
            ("VIE Engineer", "", "fixed_term"),
            ("V.I.E. Engineer", "", "fixed_term"),
            ("Engineer (V.I.E)", "", "fixed_term"),
            ("Engineer", "Offered as a V.I.E. in Lisbon, for 18 months.", "fixed_term"),
            ("Data Engineer", "CDI. You mentor interns of the internship program.", "permanent"),
            ("Data Engineer", "You build pipelines.", "permanent"),
            ("", "", "permanent"),
        ):
            with self.subTest(title=title, description=description):
                self.assertEqual(contract_kind(title, description), kind)

    def test_reasons_are_for_one_company(self) -> None:
        """However its name is typed, and never for one without a name."""
        why = answered(MOTIVATION, "Your robots.", position("Example Robotics", "Another Job"))
        for company, expected in (
            ("example robotics", True), ("Éxample Robotics", True),
            ("Example", False), ("Example Robotics Labs", False), ("", False),
        ):  # fmt: skip
            with self.subTest(company):
                found = suggestions(position(company), why)
                self.assertEqual(found, {MOTIVATION: "Your robots."} if expected else {})
        nameless = position("")
        self.assertEqual(suggestions(nameless, answered(MOTIVATION, "All.", nameless)), {})

    def test_the_right_to_work_is_for_one_country(self) -> None:
        """A country can be written in another language."""
        permit = answered(PERMIT, "I need a visa.", position(country="Germany"))
        for country, expected in (("Allemagne", True), ("Canada", False), ("", False)):
            with self.subTest(country):
                found = suggestions(position("Third Lab", country=country), permit)
                self.assertEqual(found, {PERMIT: "I need a visa."} if expected else {})


class StoredAnswersTest(unittest.TestCase):
    """What the applications hold, and what the questions make of it."""

    def setUp(self) -> None:
        self.db = FakeDB(professionals=[{"_id": PERSON, "name": "Ada Lovelace"}])

    def store(self, *answers: tuple[Any, Any], day: int = 1, **changes: Any) -> dict[str, Any]:
        """An application of December with its answers, and its posting."""
        posting = {
            "_id": ObjectId(), "professionalId": PERSON, "company": "Example Robotics",
            "title": "Software Intern", "country": "Canada", "description": INTERNSHIP,
        }  # fmt: skip
        application = {
            "professionalId": PERSON,
            "jobPostingId": posting["_id"],
            "answeredQuestions": [
                {"question": question, "answer": answer, "origin": "before_writing"}
                for question, answer in answers
            ],
            "createdAt": datetime.datetime(2026, 12, day, 12, tzinfo=datetime.UTC),
        }
        self.db.jobPostings.insert_one(
            {name: changes.pop(name, value) for name, value in posting.items()}
        )
        self.db.applications.insert_one(application | changes)
        return application

    def read(self) -> list[tuple[str, str]]:
        """The answers as they are read."""
        return [
            (answer.question, answer.answer)
            for answer in read_earlier_answers(self.db, PERSON)
        ]

    def test_the_last_answer_comes_first(self) -> None:
        """Of the last application, and of the last document in it."""
        self.assertEqual(self.read(), [])
        self.store((START, "May 2027"), (DURATION, "6 months"), (START, "June 2027"), day=2)
        # The database returns a moment without its time zone.
        naive = datetime.datetime(2026, 12, 9, 12, tzinfo=datetime.UTC).replace(tzinfo=None)
        self.store((START, " July\n 2027 "), createdAt=naive)
        self.store((START, "April 2027"), day=1)
        self.assertEqual(
            self.read(),
            [
                (START, "July 2027"), (START, "June 2027"), (DURATION, "6 months"),
                (START, "May 2027"), (START, "April 2027"),
            ],
        )  # fmt: skip
        found = read_earlier_answers(self.db, PERSON)[0]
        self.assertEqual(found.given_on, datetime.date(2026, 12, 9))
        self.assertEqual(found.position, position())

    def test_only_what_this_person_answered_before_writing(self) -> None:
        """Not what a form of the company asked, nor what somebody else said."""
        self.store((START, "July 2027"), professionalId=ObjectId())
        form = {"question": START, "answer": "May 2027", "origin": "application_form"}
        self.store(answeredQuestions=[form])
        self.assertEqual(self.read(), [])

    def test_a_record_of_another_shape_suggests_nothing(self) -> None:
        """It can be from another version, or changed by hand."""
        shapes: tuple[dict[str, Any], ...] = (
            {"createdAt": None}, {"createdAt": "2026-12-01"}, {"jobPostingId": ObjectId()},
            {"company": ""}, {"company": ["Example"]}, {"title": {"en": "Intern"}},
            {"country": "x" * 301}, {"answeredQuestions": {"origin": "before_writing"}},
        )  # fmt: skip
        for changes in shapes:
            with self.subTest(changes):
                self.store((START, "July 2027"), **changes)
                self.assertEqual(self.read(), [])
        self.store((START, {"en": "July 2027"}))
        self.store((START, ""), (None, "July 2027"))
        self.assertEqual(self.read(), [("", "July 2027")])

    def ask(self, **changes: Any) -> dict[str, dict[str, Any]]:
        """The questions about another position, by their number."""
        about = {
            "document_mode": "both", "role": "Robotics Intern", "company": "Third Lab",
            "country": "Canada", "job_description": f"{INTERNSHIP} Visa sponsorship.",
        }  # fmt: skip
        service = DocumentStudioService(db_factory=lambda: DatabaseClient(db=self.db))
        client = LocalClient(create_app(service))
        response = client.post("/api/pipeline/clarify", json=about | changes)
        self.assertEqual(response.status_code, 200, response.text)
        return {question["label"]: question for question in response.json()["questions"]}

    def test_the_questions_suggest_what_is_stored(self) -> None:
        """Nothing is stored or answered by asking."""
        self.store(
            (START, "July 2099"), (DURATION, "5 to 6 months"), (MOTIVATION, "Your robots."),
            (PERMIT, "I have a permit."),
        )  # fmt: skip
        asked = self.ask()
        source = "Suggested from your answer for Software Intern at Example Robotics on "
        for label, answer in (
            (START, "July 2099"), (DURATION, "5 to 6 months"), (PERMIT, "I have a permit."),
        ):  # fmt: skip
            self.assertEqual(asked[label]["suggested_default"], answer)
            self.assertEqual(asked[label]["suggestion_source"], f"{source}December 1, 2026.")
        self.assertEqual(asked[MOTIVATION]["suggested_default"], "")
        self.assertEqual(asked[MOTIVATION]["suggestion_source"], "")
        self.assertEqual(
            self.ask(company="Example Robotics")[MOTIVATION]["suggested_default"], "Your robots."
        )
        self.assertEqual(self.db.applications.writes, 0)

    def test_the_questions_do_without_a_database(self) -> None:
        """They are asked as if nothing had been answered before."""
        self.store((START, "July 2099"))
        with (
            patch.object(self.db.applications, "find", side_effect=RuntimeError("gone")),
            self.assertLogs("src.api.question_suggestions", "WARNING"),
        ):
            self.assertEqual(self.ask()[START]["suggestion_source"], "")
        self.db.professionals.docs.clear()
        self.assertEqual(self.ask()[START]["suggested_default"], "")


if __name__ == "__main__":
    unittest.main()
