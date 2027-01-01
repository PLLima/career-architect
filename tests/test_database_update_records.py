"""What the update does with each field: it is converted, asked about or left as it is."""

from __future__ import annotations

import copy
import datetime
import json
import unittest
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from bson.objectid import ObjectId

from scripts.database_update.judgments import find_changes, is_identical, shown
from scripts.database_update.problems import UpdateError
from scripts.database_update.questions import Answers
from scripts.database_update.report import write_report
from scripts.database_update.structure import (
    STRUCTURE,
    bring_in_form,
    expected,
    shape_at,
)
from scripts.update_database import rehearse
from tests.older_database import (
    Command,
    folder_for,
    older_database,
    stored,
    todays_database,
)

type Record = dict[str, Any]
type Edit = Callable[[Record], None]

_NOW = datetime.datetime(2026, 12, 20, 9, 30, tzinfo=datetime.UTC)


def _set(*path: str | int, to: Any) -> Edit:
    """An edit that puts a value at a place."""

    def edit(record: Record) -> None:
        target: Any = record
        for part in path[:-1]:
            target = target[part]
        target[path[-1]] = to

    return edit


def _remove(*path: str | int) -> Edit:
    """An edit that takes a field away."""

    def edit(record: Record) -> None:
        target: Any = record
        for part in path[:-1]:
            target = target[part]
        del target[path[-1]]

    return edit


class TodayTest(unittest.TestCase):
    """The database as the app stores it today, in which one thing is different."""

    def setUp(self) -> None:
        self.folder = folder_for(self)
        self.start()

    def start(self) -> None:
        """Begin with a database without a difference."""
        self.db = todays_database()
        self.command = Command(self.db, self.folder)

    def record(self, collection: str) -> Record:
        """The second record of a collection, or its only one."""
        return self.db.get_collection(collection).docs[:2][-1]


def _forget_form(posting: Record) -> None:
    """The standard form is absent, and so is which text it was written from."""
    del posting["brief"], posting["briefBasis"]


class ConvertedFieldsTest(TodayTest):
    """Another form of the same value is converted without a question."""

    def test_the_form_of_a_value_changes_and_nothing_else(self) -> None:
        """What a record becomes is exactly what the app would have stored."""
        # The database returns moments without a time zone.
        moment = _NOW.replace(tzinfo=None)
        link = str(self.record("professionals")["skills"][0]["_id"])
        cases: tuple[tuple[str, Edit, Edit], ...] = (
            # The collection, how it was stored, and what it has to be.
            ("resumes", _set("metadata", "generatedAt", to=moment),
             _set("metadata", "generatedAt", to="2026-12-20T09:30:00+00:00")),
            ("resumes", _set("metadata", "generatedAt", to="2026-12-20T10:30:00+01:00"),
             _set("metadata", "generatedAt", to="2026-12-20T09:30:00+00:00")),
            ("coverLetters", _set("metadata", "templateUsed", to="targeted_application"),
             _set("metadata", "templateUsed", to="cover_letter")),
            ("coverLetters", _set("metadata", "targetCountry", to="Frankreich"),
             _set("metadata", "targetCountry", to="Frankreich")),
            ("coverLetters", _set("metadata", "targetCountry", to="FR"),
             _set("metadata", "targetCountry", to="France")),
            ("resumes", _set("metadata", "targetLanguage", to="pt"),
             _set("metadata", "targetLanguage", to="pt-br")),
            ("applications", _remove("sentDocuments"), _set("sentDocuments", to=[])),
            ("applications", _set("notes", to=None), _set("notes", to="")),
            ("applications", _set("companyResearchOriginal", to=""), lambda _: None),
            ("applications", _set("notesOriginal", to=""), lambda _: None),
            ("applications", _set("statusHistory", 0, "date", to=""),
             _remove("statusHistory", 0, "date")),
            ("applications", _set("stageOrder", to=None), lambda _: None),
            ("jobPostings", _set("brief", "team", to=[]), lambda _: None),
            ("jobPostings", _set("brief", to=None), _forget_form),
            ("jobPostings", lambda record: record.update(brief=None, briefBasis=None),
             _forget_form),
            ("jobPostings", _set("status", to=None), _set("status", to="unknown")),
            ("professionals", _set("contact", "website", to=""), lambda _: None),
            ("professionals", _set("contact", "linkedin", to=""), lambda _: None),
            ("professionals", _set("contact", "github", to=""), lambda _: None),
            ("professionals", _set("contact", "github", to=None), lambda _: None),
            ("professionals", _set("experiences", 0, "techStackRefs", to=[ObjectId(link)]),
             _set("experiences", 0, "techStackRefs", to=[link])),
            ("professionals", _set("experiences", 0, "techStackRefs", to=[link, "gone"]),
             _set("experiences", 0, "techStackRefs", to=[link])),
            ("professionals", _remove("projects", 0, "metadata", "showOnWebsite"),
             _set("projects", 0, "metadata", "showOnWebsite", to=False)),
            ("professionals", _remove("metadata", "websiteMaxProjects"),
             _set("metadata", "websiteMaxProjects", to=6)),
            ("companies", _set("researchedAt", to=None), _set("researchedAt", to=None)),
        )  # fmt: skip
        for number, (collection, edit, correct) in enumerate(cases):
            with self.subTest(collection=collection, number=number):
                self.start()
                if collection == "jobPostings":
                    # The match was worked out from the standard form: it is not about this.
                    self.record("applications").pop("matchScore")
                wanted = todays_database()
                if collection == "jobPostings":
                    wanted.applications.docs[1].pop("matchScore")
                edit(self.record(collection))
                correct(wanted.get_collection(collection).docs[:2][-1])
                self.assertEqual(self.command.write(), 0, self.command.err)
                self.assertEqual(stored(self.db), stored(wanted))
                self.assertIn("There is nothing to do.", self.command.out)

    def test_what_a_standard_form_does_not_say_is_not_reported(self) -> None:
        """A part that the posting does not have, and which text an older form is about."""
        posting = self.record("jobPostings")
        del posting["brief"]["tools"], posting["briefBasis"]
        self.command()
        self.assertIn("There is nothing to do.", self.command.out)


class QuestionsTest(TodayTest):
    """What only a person can know is asked, and the answer has to fit."""

    def ask(self, collection: str, edit: Edit) -> tuple[str, dict[str, Any]]:
        """The one question about a record after an edit; the part of its ID after the record."""
        self.start()
        record = self.record(collection)
        edit(record)
        [(name, question)] = self.command.questions().items()
        start = f"{collection}/{record['_id']}/"
        self.assertTrue(name.startswith(start), name)
        return name.removeprefix(start), question

    def answer(self, name: str, answer: Any) -> int:
        """Convert with this answer to a question."""
        return self.command.write("--answers", self.command.answers({name: answer}))

    def test_each_problem_is_one_question(self) -> None:
        """It names the place and the rule; a wrong answer is refused, and a right one stored."""
        cases: tuple[tuple[str, Edit, str, Any, Any, Any], ...] = (
            # Collection, edit, place, an answer that is refused, one that fits, what is stored.
            ("applications", _set("channel", to="pigeon"), "channel", "owl", "none", None),
            ("applications", _set("channel", to="pigeon"), "channel", 7, "email", "email"),
            ("resumes", _set("finalOutput", "pdfUrl", to=7), "finalOutput.pdfUrl", 8, "a", "a"),
            ("applications", _set("statusHistory", 1, "state", to="?"), "statusHistory.2.state",
             "hired", "waiting", "waiting"),
            ("applications", _set("statusHistory", 1, "date", to="soon"), "statusHistory.2.date",
             "2999-01-01", "2026-12-01", "2026-12-01"),
            ("applications", _set("statusHistory", 1, "date", to="soon"), "statusHistory.2.date",
             "later", "none", None),
            ("applications", _remove("createdAt"), "createdAt", "yesterday",
             "2026-12-20T09:30:00+01:00",
             datetime.datetime(2026, 12, 20, 8, 30, tzinfo=datetime.UTC)),
            ("jobPostings", _set("country", to="Atlantis"), "country", "Utopia", "France",
             "France"),
            ("jobPostings", _set("company", to=""), "company", "", "Globex", "Globex"),
            ("jobPostings", _set("status", to="lost"), "status", "gone", "closed", "closed"),
            ("jobPostings", _set("briefBasis", to="?"), "briefBasis", "0" * 63, "none", None),
            ("coverLetters", _remove("metadata", "generatedAt"), "metadata.generatedAt", "now",
             "2026-12-20T09:30:00Z", "2026-12-20T09:30:00+00:00"),
            ("resumes", _set("metadata", "templateUsed", to="poster"), "metadata.templateUsed",
             "flyer", "targeted_resume", "targeted_resume"),
            ("resumes", _set("metadata", "targetLanguage", to=5), "metadata.targetLanguage",
             "de", "en", "en"),
            ("companies", _set("type", to="club"), "type", "guild", "startup", "startup"),
            ("companies", _set("sources", to="none"), "sources", "x", [], []),
        )  # fmt: skip
        for number, (collection, edit, place, wrong, right, wanted) in enumerate(cases):
            with self.subTest(place=f"{collection}.{place}", number=number):
                name, question = self.ask(collection, edit)
                self.assertEqual(name, place)
                self.assertTrue(question.get("choices") or question.get("expects"))
                record = self.record(collection)
                name = f"{collection}/{record['_id']}/{place}"
                before = stored(self.db)
                self.assertEqual(self.answer(name, wrong), 1)
                self.assertIn("1 answer cannot be used:\n", self.command.err)
                self.assertIn(name, self.command.err)
                self.assertEqual(stored(self.db), before, "nothing is written")
                self.assertEqual(self.answer(name, right), 0, self.command.err)
                self.assertIn("There is nothing to do.", self.command.out)
                self.assertEqual(self._value_at(self.record(collection), place), wanted)

    def _value_at(self, record: Any, place: str) -> Any:
        for part in place.split("."):
            record = record[int(part) - 1] if part.isdecimal() else record.get(part)
        return record

    def test_an_entry_is_named_by_its_id(self) -> None:
        """Its place in the list can change until the answer is there."""
        for section, edit, place, wrong, right in (
            ("projects", _set("projects", 0, "timeline", "startDate", to="2026"),
             "timeline.startDate", "2026-13", "2026-02"),
            ("projects", _set("projects", 0, "name", to={}), "name", {}, {"en": "Weather Map"}),
            ("education", _remove("education", 0, "metadata", "ongoing"), "metadata.ongoing",
             "maybe", True),
            ("skills", _set("skills", 0, "category", to="magic"), "category", "x", "hard_skill"),
            ("achievements", _set("achievements", 0, "dateIssued", to=["May"]), "dateIssued.1",
             "June", "2026-05"),
            ("languages", _set("languages", 0, "level", to={"de": "Gut"}), "level",
             {"de": "Gut"}, {"en": "Good"}),
        ):  # fmt: skip
            with self.subTest(section=section, place=place):
                name, question = self.ask("professionals", edit)
                entry = self.record("professionals")[section][0]
                self.assertEqual(name, f"{section}.{entry['_id']}.{place}")
                name = f"professionals/{self.record('professionals')['_id']}/{name}"
                self.assertIn(f"professionals, \"{question['question'].split('\"')[1]}\"",
                              question["question"])  # fmt: skip
                self.assertEqual(self.answer(name, wrong), 1, self.command.out)
                self.assertEqual(self.answer(name, right), 0, self.command.err)
                self.assertIn("There is nothing to do.", self.command.out)

    def test_an_unknown_field_is_kept_or_taken_away(self) -> None:
        """Only its owner knows whether somebody else needs it."""
        edit = _set("metadata", "mood", to="good")
        place, question = self.ask("resumes", edit)
        self.assertEqual(place, "metadata.mood")
        self.assertEqual(list(question["choices"]), ["remove", "keep"])
        self.assertIn("The structure has no such field. It holds \"good\"", question["question"])
        for answer in ("keep", "remove"):
            self.start()
            record = self.record("resumes")
            edit(record)
            name = f"resumes/{record['_id']}/metadata.mood"
            self.assertEqual(self.answer(name, answer), 0, self.command.err)
            self.assertEqual("mood" in record["metadata"], answer == "keep")
            self.assertIn("There is nothing to do.", self.command.out)

    def test_an_older_status_that_says_something_else_is_asked_about(self) -> None:
        """The app shows the steps, and nobody but the person knows whether they are right."""
        older = {"status": {"stage": "offer", "state": "accepted"}, "appliedAt": "2026-10-01"}
        place, question = self.ask("applications", lambda record: record.update(older))
        self.assertEqual(place, "steps")
        self.assertIn('status stage: "offer"; state: "accepted"', question["question"])
        self.assertIn('and appliedAt "2026-10-01"', question["question"])
        name = f"applications/{self.record('applications')['_id']}/steps"
        self.assertEqual(self.answer(name, "steps"), 0, self.command.err)
        self.assertFalse(older.keys() & self.record("applications").keys())

    def test_a_match_that_cannot_be_read_is_one_question(self) -> None:
        """The app shows it as not checked; nobody can answer for its parts."""
        place, question = self.ask("applications", _remove("matchScore", "score"))
        self.assertEqual(place, "matchScore")
        self.assertEqual(list(question["choices"]), ["remove", "keep"])
        application = self.record("applications")
        self.assertIn("lines", application["matchScore"])
        self.answer(f"applications/{application['_id']}/matchScore", "remove")
        self.assertNotIn("matchScore", application)
        self.assertIn("There is nothing to do.", self.command.out)

    def test_the_order_of_steps_and_stages_is_checked(self) -> None:
        """What cannot be is said as the forms of the app say it."""
        early = {"stage": "assessment", "state": "to_do", "date": "2026-01-01", "note": ""}
        for edit, place in (
            (lambda record: record["statusHistory"].append(early), "statusHistory"),
            (_set("statusHistory", to=[]), "statusHistory"),
            (_set("statusHistory", to=["?"]), "statusHistory"),
            (_set("stageOrder", to=["interview"]), "stageOrder"),
            (_set("eventName", to="Career Fair 2026"), "eventName"),
            (_set("coverLetterId", to=None), "sentDocuments"),
            (lambda record: record["answeredQuestions"].extend(
                dict(record["answeredQuestions"][0]) for _ in range(200)), "answeredQuestions"),
        ):  # fmt: skip
            with self.subTest(place=place):
                self.assertEqual(self.ask("applications", edit)[0], place)

    def test_records_that_belong_together_are_noted(self) -> None:
        """A gap that this update cannot fill is said, and nothing is invented."""
        self.db.jobPostings.docs.pop(0)
        self.db.applications.docs.pop(2)
        self.db.companies.docs[0]["_id"] = "globex"
        self.assertEqual(self.command(), 0)
        for note in (
            "a posting that is gone: Its job posting is no longer in the database.",
            "Developer at Umbrella: No application belongs to it.",
            "companies globex, Globex: Its ID is not one that the app gives",
        ):
            self.assertIn(note, self.command.out)

    def test_answers_can_come_one_after_the_other(self) -> None:
        """A record waits for all of its questions, and the others are not asked again."""
        letter, posting = self.record("coverLetters"), self.record("jobPostings")
        del letter["metadata"]["generatedAt"]
        # There is only one type of letter, so nobody has to say it.
        letter["metadata"]["templateUsed"] = None
        posting["status"] = "lost"
        letter["mood"] = "good"
        asked = self.command.questions()
        self.assertEqual(len(asked), 3)
        moment = next(name for name in asked if name.endswith("generatedAt"))
        # The database knows when it got the record.
        given = {moment: asked[moment]["suggestion"]}
        self.command.write("--answers", self.command.answers(given))
        self.assertIn("mood", letter)
        self.assertNotIn("generatedAt", letter["metadata"])
        self.assertIn("2 questions are left.", self.command.out)
        given |= {name: "remove" if "mood" in name else "closed" for name in asked.keys() - given}
        given["resumes/1/person"] = "keep"
        self.command.write("--answers", self.command.answers(given))
        self.assertEqual(letter["metadata"]["generatedAt"], given[moment])
        self.assertNotIn("mood", letter)
        self.command("--answers", self.command.answers(given))
        self.assertIn("Answers that nothing asks for any more", self.command.out)
        self.assertIn("    resumes/1/person", self.command.out)


def _places(value: Any, path: tuple[Any, ...] = ()) -> Iterator[tuple[Any, ...]]:
    """Every place in a record, with the first item of each list."""
    items = value.items() if isinstance(value, dict) else ()
    for name, item in enumerate(value[:1]) if isinstance(value, list) else items:
        yield (*path, name)
        yield from _places(item, (*path, name))


class OddValuesTest(unittest.TestCase):
    """Nobody knows what another version, or somebody by hand, left in a database."""

    def test_no_value_stops_the_report(self) -> None:
        """What does not belong is converted, asked about or named, and never changed silently."""
        simple = (None, 7, 1.5, True, "x", "", ObjectId())
        odd_values: tuple[Any, ...] = (*simple, [], {}, ["x"], {"a": 1}, [None])
        older = stored(older_database()[0])
        places = [
            (name, path) for name, found in older.items() for path in _places(found[len(found) > 1])
        ]
        for number, (name, path) in list(enumerate(places))[::5]:
            odd = odd_values[number // 5 % len(odd_values)]
            with self.subTest(collection=name, path=path, odd=odd):
                records = copy.deepcopy(older)
                _set(*path, to=odd)(records[name][len(records[name]) > 1])
                try:
                    findings = rehearse(records, Answers()).findings
                except UpdateError as exc:
                    # The app itself cannot read a list where there is none.
                    self.assertRegex(str(exc), "^The app cannot show the applications")
                    continue
                self.assertTrue(findings.questions or findings.conversion.is_done)
                self.assertEqual([one for one in findings.differences if not one.is_announced], [])
                self.assertTrue(write_report(findings, _NOW))


class StructureTest(unittest.TestCase):
    """The structure itself, and how values are compared and shown."""

    def test_every_place_says_what_belongs_there(self) -> None:
        """A question about any field can be asked."""
        def walk(shape: Any, path: tuple[Any, ...]) -> int:
            self.assertTrue(expected(shape))
            if isinstance(shape, dict):
                return sum(walk(one, (*path, name)) for name, one in shape.items())
            return walk(shape[0], (*path, 0)) if isinstance(shape, list) else 1

        for name, shape in STRUCTURE.items():
            self.assertGreater(walk(shape, (name,)), 5)
        with self.assertRaises(KeyError):
            shape_at(STRUCTURE["resumes"], ("metadata", "generatedAt", "year"))
        self.assertEqual(len(bring_in_form("?", STRUCTURE["resumes"])[1]), 1)

    def test_the_document_names_the_same_fields(self) -> None:
        """Where the description of the database is at hand, it names every known field."""
        described = Path(__file__).parents[1] / "def-database-structure.md"
        if not described.is_file():
            self.skipTest("the description of the database is not in the repository")
        text = described.read_text(encoding="utf-8")

        def names(shape: Any) -> set[str]:
            if isinstance(shape, dict):
                known = {name.removesuffix("?") for name in shape}
                return known.union(*map(names, shape.values()))
            return names(shape[0]) if isinstance(shape, list) else set()

        for collection, shape in STRUCTURE.items():
            missing = {name for name in names(shape) if name not in text}
            self.assertEqual(missing, set(), collection)

    def test_values_that_only_look_alike_differ(self) -> None:
        """1, 1.0 and true are not the same in the database."""
        self.assertFalse(is_identical({"a": 1}, {"a": True}))
        self.assertFalse(is_identical([1], [1.0]))
        self.assertTrue(is_identical([{"a": None}], [{"a": None}]))
        change = next(find_changes({"a": [1, 2]}, {"a": [1]}))
        self.assertEqual((change.path, change.before, change.after), (("a",), [1, 2], [1]))

    def test_a_long_value_is_shortened(self) -> None:
        """The report stays readable."""
        self.assertEqual(shown(["x" * 100]), "a list of 1")
        self.assertEqual(shown({}), "nothing")
        self.assertEqual(len(shown("x" * 200)), 91)
        self.assertEqual(shown({"a": "x" * 100}), "1 field (a)")
        self.assertEqual(json.loads(shown("a\nb").replace("\n", " ")), "a b")
