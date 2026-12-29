"""The update of a whole database: from the forms up to v2.5.0 to the one the app stores today."""

from __future__ import annotations

import copy
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

from pymongo.errors import ConnectionFailure, OperationFailure

from scripts.database_update.conversion import convert
from scripts.database_update.problems import UpdateError
from scripts.database_update.questions import Answers
from scripts.database_update.structure import NEVER_CONVERTED, STRUCTURE
from scripts.database_update.views import Difference, look_at
from src.db.application_records import in_current_form
from tests.fake_mongo import FakeCollection, FakeDB
from tests.older_database import (
    ACME,
    PAGE,
    Command,
    before_each_write,
    folder_for,
    older_database,
    stored,
    todays_database,
)

DONE = "Every record has the form of today. There is nothing to do."
SAME = "The same before and after: every application, posting and document"
# Every application and posting, five resumes, a letter and the person.
WRITES = 13


def writes_of(database: FakeDB) -> int:
    """How often something was written."""
    return sum(collection.writes for collection in vars(database).values())


class DatabaseUpdateTest(unittest.TestCase):
    """The invented database of v2.5.0, and what it has to become."""

    def setUp(self) -> None:
        self.older, self.today = older_database()
        self.command = Command(self.older, folder_for(self))
        self.writes_before = writes_of(self.older)

    @property
    def writes(self) -> int:
        """How often something was written by the update."""
        return writes_of(self.older) - self.writes_before


class ReportTest(DatabaseUpdateTest):
    """What the command says while it only reads."""

    def test_nothing_is_written_without_being_asked(self) -> None:
        """The report says what differs, in what, and what would be written."""
        before = stored(self.older)
        self.assertEqual(self.command(), 0)
        self.assertEqual(stored(self.older), before)
        self.assertEqual(self.writes, 0)
        for line in (
            "14 records read.",
            "13 records can be converted, and no question is left.",
            "applications      3 records: 3 can be converted, 0 waiting for an answer, 0 already",
            "companies          1 record: 0 can be converted, 0 waiting for an answer, 1 already",
            "   3 records: applications.status is taken away (the last step says it)",
            "   3 records: jobPostings.source is taken away (the application says it now)",
            "    1 record: professionals.experiences.*.techStackRefs.* changes its form",
            "4 resumes without a difference.",
            'eventName is added: "Career Fair 2026"',
            "        projects: Chess Engine",
            SAME,
            "Nothing was written to the database.",
        ):
            with self.subTest(line):
                self.assertIn(line, self.command.out)
        self.assertEqual(self.command.err, "")

    def test_what_the_app_stores_today_has_no_difference(self) -> None:
        """A field that is new in the app, and that the structure does not know, is found here."""
        self.command.database = todays_database()
        self.assertEqual(self.command(), 0)
        self.assertIn(DONE, self.command.out)
        self.assertIn("What the app shows\n------------------\nThe same", self.command.out)
        self.assertNotIn("Questions", self.command.out)

    def test_an_empty_database_has_nothing_to_do(self) -> None:
        """No collection has to exist."""
        self.command.database = FakeDB(professionals=[])
        self.assertEqual(self.command(), 0)
        self.assertIn(DONE, self.command.out)

    def test_every_collection_is_known(self) -> None:
        """A collection that the structure does not have is named, and stays."""
        self.assertEqual({*STRUCTURE, *NEVER_CONVERTED}, set(vars(self.older)))
        drafts = vars(self.older)["drafts"] = FakeCollection([{"_id": 1}])
        self.assertEqual(self.command.write(), 0, self.command.err)
        self.assertEqual(drafts.docs, [{"_id": 1}])
        self.command()
        self.assertIn("drafts: the structure has no such collection. It stays", self.command.out)


class WritingTest(DatabaseUpdateTest):
    """What the command writes."""

    def test_every_record_gets_the_form_of_today(self) -> None:
        """What was older is what the app would have stored, and looks the same in the app."""
        shown = look_at(self.older)
        self.assertEqual(self.command.write(), 0, self.command.err)
        self.assertEqual(stored(self.older), stored(self.today))
        self.assertEqual(look_at(self.older), shown)
        self.assertEqual(self.writes, WRITES, "one write for each record")
        self.assertIn("13 records converted.\nThe app shows the same as before.", self.command.out)
        self.assertIn(f"A second look: {DONE}", self.command.out)

    def test_a_second_run_changes_nothing(self) -> None:
        """Nothing that is done is done again."""
        self.command.write()
        before = stored(self.older)
        self.assertEqual(self.command.write(), 0, self.command.err)
        self.assertEqual(self.writes, WRITES)
        self.assertEqual(stored(self.older), before)
        self.assertIn("0 records converted.\nThe app shows the same as before.", self.command.out)

    def test_an_application_changes_before_its_posting(self) -> None:
        """How it was found is in both for a moment, and never in none of them."""
        seen: list[tuple[int, int]] = []

        def look(_: int) -> None:
            pairs = zip(self.older.applications.docs, self.older.jobPostings.docs, strict=True)
            told = [("source" in one, "source" in posting) for one, posting in pairs]
            self.assertNotIn((False, False), told)
            seen.append((sum(one for one, _ in told), sum(posting for _, posting in told)))

        with before_each_write(self.older, look):
            self.command.write()
        self.assertIn((3, 3), seen)
        self.assertEqual([stands for stands in seen if stands[1] < 3], [(3, 2), (3, 1)])

    def test_being_stopped_anywhere_loses_nothing(self) -> None:
        """The app shows the same after every write, and doing it again completes it."""
        shown = look_at(self.older)
        before = copy.deepcopy(self.older)
        for kind, code in ((KeyboardInterrupt(), 130), (ConnectionFailure("host:27017"), 1)):
            for stopped_at in range(WRITES):
                with self.subTest(kind=type(kind).__name__, stopped_at=stopped_at):
                    self.command.database = self.older = copy.deepcopy(before)

                    def stop(count: int, at: int = stopped_at, why: BaseException = kind) -> None:
                        if count == at:
                            raise why

                    with before_each_write(self.older, stop):
                        self.assertEqual(self.command.write(), code)
                    self.assertEqual(self.writes, stopped_at)
                    self.assertEqual(look_at(self.older), shown)
                    self.assertNotIn("Traceback", self.command.err)
                    self.assertNotIn("27017", self.command.err)
                    self.assertEqual(self.command.write(), 0, self.command.err)
                    self.assertEqual(self.writes, WRITES)
                    self.assertEqual(stored(self.older), stored(self.today))

    def test_a_record_that_changed_meanwhile_is_judged_again(self) -> None:
        """What somebody enters at the same time stays, and gets the new form, too."""
        application = self.older.applications.docs[1]

        def change(count: int) -> None:
            if count == 0:
                application["notes"] = "Ask for Bob."

        with before_each_write(self.older, change):
            self.assertEqual(self.command.write(), 0, self.command.err)
        self.assertEqual(application["notes"], "Ask for Bob.")
        self.assertNotIn("status", application)
        self.assertEqual(self.writes, WRITES)
        about = f"the copy holds them as before: applications {application['_id']}\n"
        self.assertIn(about, self.command.out)
        self.assertIn("The app shows something else, unless you changed it now", self.command.out)
        self.assertIn(DONE, self.command.out)

    def test_what_the_app_converts_itself_meanwhile_is_left_alone(self) -> None:
        """The app gives an application its new form with its next change."""
        application, posting = self.older.applications.docs[1], self.older.jobPostings.docs[1]

        def change(count: int) -> None:
            if count == 0:
                formed = in_current_form(application, posting) | {"source": "school"}
                application.clear()
                application.update(formed)

        with before_each_write(self.older, change):
            self.command.write()
        self.assertEqual(application["source"], "school")
        self.assertEqual(self.writes, WRITES - 1)

    def test_a_database_that_never_rests_is_left_alone(self) -> None:
        """It gives up instead of trying forever."""
        application = self.older.applications.docs[0]

        def change(count: int) -> None:
            application["notes"] = f"Note {count}"

        with before_each_write(self.older, change), self.assertRaisesRegex(UpdateError, "Close"):
            convert(self.older, Answers())

    def test_a_refused_write_says_so_without_the_credentials(self) -> None:
        """An error of the database is one sentence."""
        address = "mongodb://ada:secret-word@db.example"

        def refuse(_: int) -> None:
            raise OperationFailure(f"not allowed at {address}")

        with before_each_write(self.older, refuse), patch("src.config.Config.MONGODB_URI", address):
            self.assertEqual(self.command.write(), 1)
        self.assertIn("OperationFailure: not allowed at", self.command.err)
        self.assertNotIn("secret-word", self.command.err)

    def test_nothing_is_written_when_the_app_would_show_something_else(self) -> None:
        """A difference that no change explains is a mistake of the update."""
        wrong = Difference(("resumes", "1", "record"), {"a": 1}, {"a": 2}, is_announced=False)
        with patch("scripts.update_database.compare", return_value=[wrong]):
            self.assertEqual(self.command(), 0)
            self.assertIn("DIFFERENT WITHOUT A REASON, so nothing can be", self.command.out)
            self.assertEqual(self.command.write(), 1)
        self.assertIn("resumes 1 (record): a: 1 becomes a: 2", self.command.err)
        self.assertEqual(self.writes, 0)

    def test_an_unexpected_mistake_shows_no_value(self) -> None:
        """No stack trace, and nothing of what a record holds."""
        with patch("scripts.update_database.rehearse", side_effect=ValueError("ada@example.com")):
            self.assertEqual(self.command(), 1)
        self.assertEqual(
            self.command.err,
            "Something unexpected went wrong (ValueError). What was converted stays converted, "
            "and nothing else changed.\n",
        )


class ResumeEntriesTest(DatabaseUpdateTest):
    """The page of a resume says which entries it shows."""

    def setUp(self) -> None:
        super().setUp()
        self.profile = self.older.professionals.docs[0]
        self.first, self.second, self.third = self.older.resumes.docs[:3]

    def report_of(self, database: FakeDB, answers: Path) -> str:
        """The report about another database, with these answers."""
        command = Command(database, self.command.folder)
        self.assertEqual(command("--answers", answers), 0, command.err)
        return command.out

    def _id_of(self, section: str, position: int) -> str:
        return str(self.profile[section][position]["_id"])

    def _entries(self, resume: dict[str, Any]) -> list[str]:
        return [entry["id"] for entry in resume["resumeChoice"]["entries"]]

    def test_the_page_counts_and_the_report_says_where_the_list_differs(self) -> None:
        """An entry that was taken off the page is not in the new list, and the other way round."""
        lists = self.second["contentRefs"]
        lists["includedProjectIds"] = [self.profile["projects"][0]["_id"]]
        lists["includedInterestIds"] = [self.profile["interests"][0]["_id"]]
        self.assertEqual(self.command(), 0)
        for line in (
            "on the page, not in the list: Projects: Chess Engine, 2026-01 to today",
            "in the list, not on the page: Projects: Weather Map, 2026-01 to today",
            "in the list, not on the page: Interests: Chess",
            "Different, because of the changes above:",
        ):
            self.assertIn(line, self.command.out)
        self.assertEqual(self.command.write(), 0, self.command.err)
        self.assertEqual(self._entries(self.second), self._entries(self.third))
        self.assertIn("The app shows something else, as the report said: resumes", self.command.out)

    def test_one_answer_counts_for_every_page_with_the_same_name(self) -> None:
        """An entry that got another name since is asked about once, and nothing else waits."""
        renamed = PAGE.replace(ACME, ACME.replace("{Acme}", "{Ajax Corp}"))
        for resume in (self.first, self.second):
            resume["finalOutput"]["rawLatexCode"] = renamed
        [(name, question)] = self.command.questions().items()
        self.assertRegex(name, r"^resumes/name/experiences/[0-9a-f]{10}$")
        self.assertIn('"Ajax Corp, Engineer, Jan 2026 – Present, Paris"', question["question"])
        self.assertEqual(question["suggestion"], self._id_of("experiences", 0))
        self.assertIn("2 records waiting for it.", (self.command(), self.command.out)[1])

        self.assertEqual(self.command.write(), 0, self.command.err)
        self.assertEqual(self.writes, WRITES - 2, "everything else is converted")
        self.assertNotIn("resumeChoice", self.first)
        self.assertIn("contentRefs", self.second)
        self.assertIn("1 question is left.", self.command.out)

        answers = self.command.answers({name: question["suggestion"]})
        self.assertEqual(self.command.write("--answers", answers), 0, self.command.err)
        self.assertEqual(stored(self.older)["resumes"][2:], stored(self.today)["resumes"][2:])
        self.assertEqual(self._entries(self.first), self._entries(self.third))
        self.assertEqual(self._entries(self.second), self._entries(self.third))
        self.assertIn(DONE, self.command.out)

    def test_an_entry_that_was_never_stored_is_left_out(self) -> None:
        """The answer can be that the name stands for nothing."""
        page = PAGE.replace("Hackathon", "Spelling Bee")
        self.first["finalOutput"]["rawLatexCode"] = page
        [name] = self.command.questions()
        self.assertTrue(name.startswith("resumes/name/achievements/"))
        self.command.write("--answers", self.command.answers({name: "none"}))
        self.assertEqual(self._entries(self.first), self._entries(self.third)[:3])
        self.assertIn(DONE, self.command.out)

    def test_an_entry_that_was_deleted_since_keeps_the_name_on_the_page(self) -> None:
        """Only an older list still knows its ID, also when that resume is converted first."""
        gone = self.profile["projects"].pop(1)
        [name] = self.command.questions()
        answers = self.command.answers({name: str(gone["_id"])})
        before = copy.deepcopy(self.older)

        def stop(_: int) -> None:
            if "resumeChoice" in self.second:
                raise KeyboardInterrupt

        with before_each_write(self.older, stop):
            self.command.write("--answers", answers)
        self.assertEqual(self.command.write("--answers", answers), 0, self.command.err)
        for resume in (self.first, self.second):
            self.assertIn(
                {"section": "projects", "id": str(gone["_id"]), "title": "Chess Engine"},
                resume["resumeChoice"]["entries"],
            )
        self.assertIn(DONE, self.command.out)
        self.assertIn('gets the name on the page: "Chess Engine"', self.report_of(before, answers))

    def test_two_positions_at_one_company_are_told_apart(self) -> None:
        """A role that no entry has is asked about, although its company is known."""
        page = PAGE.replace("{Engineer}", "{Engineering Lead}")
        self.first["finalOutput"]["rawLatexCode"] = page
        self.assertEqual(self.command.questions(), {}, "its plan says which one it was")
        self.command()
        self.assertIn('on the page as "Acme, Engineering Lead, ', self.command.out)
        self.first["finalOutput"]["latexPromptContext"] = ""
        [question] = self.command.questions().values()
        self.assertIn("Engineering Lead", question["question"])
        self.first["finalOutput"]["rawLatexCode"] = PAGE.replace("{Engineer}", "{Intern}")
        self.command.write()
        self.assertIn(self._id_of("experiences", 1), self._entries(self.first))

    def test_a_page_that_cannot_be_read_is_asked_about(self) -> None:
        """The person names every entry; nothing is taken from an old list without a word."""
        self.second["finalOutput"]["rawLatexCode"] = "\\begin{document}Hello\\end{document}"
        [(name, question)] = self.command.questions().items()
        self.assertEqual(name, f"resumes/{self.second['_id']}/entries")
        self.assertIn("Projects: Chess Engine", question["question"])
        self.assertIn("a list of choices", question["expects"])
        wanted = [self._id_of("projects", 0), self._id_of("education", 0)]
        for answer, code in (("x", 1), (["x"], 1), (wanted, 0)):
            with self.subTest(answer):
                answers = self.command.answers({name: answer})
                self.assertEqual(self.command.write("--answers", answers), code)
        self.assertEqual(self._entries(self.second), wanted[::-1])

    def test_a_resume_of_nobody_stays_as_it_is(self) -> None:
        """Without its person, nothing can say what its entries are."""
        self.first["professionalId"] = self.first["_id"]
        [(name, question)] = self.command.questions().items()
        self.assertEqual(name, f"resumes/{self.first['_id']}/person")
        self.assertEqual(list(question["choices"]), ["keep"])
        before = copy.deepcopy(self.first)
        self.command.write("--answers", self.command.answers({name: "keep"}))
        self.assertEqual(self.first, before)
        self.assertIn(DONE, self.command.out)

    def test_a_master_cv_has_no_list(self) -> None:
        """It shows everything that is stored."""
        master = self.older.resumes.docs[3]
        master["contentRefs"] = {"includedProjectIds": [self.profile["projects"][0]["_id"]]}
        self.command.write()
        self.assertFalse({"contentRefs", "resumeChoice"} & master.keys())
        self.assertIn(DONE, self.command.out)

    def test_a_list_of_today_stays_with_its_about_text(self) -> None:
        """Only a list that cannot be read is written again."""
        self.command.database = self.older = todays_database()
        online = self.older.resumes.docs[4]
        self.assertIn("about", online["resumeChoice"])
        self.older.resumes.docs[1]["resumeChoice"] = {"entries": "?"}
        self.command.write()
        self.assertIn("about", online["resumeChoice"])
        self.assertEqual(len(self._entries(self.older.resumes.docs[1])), 4)
