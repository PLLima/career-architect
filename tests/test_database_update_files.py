"""The copy to go back to, the file with the answers, and what the command refuses."""

from __future__ import annotations

import contextlib
import datetime
import io
import json
import os
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

from bson import json_util
from bson.int64 import Int64

from scripts.database_update.copies import find_older, make_copy, read_copy
from scripts.database_update.problems import UpdateError
from scripts.database_update.questions import read_answers
from scripts.database_update.snapshot import MemoryDatabase
from scripts.update_database import main
from tests.fake_mongo import FakeDB
from tests.older_database import Command, folder_for, older_database, stored


class FilesTest(unittest.TestCase):
    """The older database, and a folder for its files."""

    def setUp(self) -> None:
        self.folder = folder_for(self)
        self.older, self.today = older_database()
        self.command = Command(self.older, self.folder)
        self.before = stored(self.older)

    def assert_refused(self, reason: str, *options: str | Path) -> None:
        """The command says why, and nothing changed."""
        self.assertEqual(self.command(*options), 1)
        self.assertRegex(self.command.err, reason)
        self.assertNotIn("Traceback", self.command.err)
        self.assertEqual(stored(self.older), self.before)


class CopyTest(FilesTest):
    """Nothing is written over what no copy holds."""

    def test_a_copy_holds_every_record_and_is_for_its_owner_alone(self) -> None:
        """It has the format of MongoDB's own tools: one list of records for each collection."""
        target = self.folder / "copy"
        self.assertEqual(self.command("--make-copy", target), 0, self.command.err)
        self.assertIn("14 records copied to", self.command.out)
        self.assertEqual(target.stat().st_mode & 0o777, 0o700)
        self.assertEqual(
            sorted(file.name for file in target.iterdir()),
            ["applications.json", "companies.json", "coverLetters.json", "jobPostings.json",
             "professionals.json", "resumes.json"],
        )  # fmt: skip
        self.assertEqual({file.stat().st_mode & 0o777 for file in target.iterdir()}, {0o600})
        records = json.loads((target / "resumes.json").read_text(encoding="utf-8"))
        self.assertIn("$oid", records[0]["_id"])
        self.assertEqual(read_copy(target), self.before)
        self.assertEqual([one.name for one in self.folder.iterdir()], ["copy"])

    def test_a_copy_keeps_the_type_of_every_value(self) -> None:
        """Also what the app does not store itself, and a copy from another program is as good."""
        moment = datetime.datetime(2026, 12, 20, 9, 30, 0, 123000, tzinfo=datetime.UTC)
        odd: dict[str, Any] = {
            "_id": 1, "long": Int64(5), "whole": 5, "real": 5.0, "yes": True, "nothing": None,
            "moment": moment.replace(tzinfo=None), "text": "é\n\"", "list": [[], {}],
        }  # fmt: skip
        database = MemoryDatabase({"companies": [odd]})
        target = self.folder / "copy"
        make_copy(database, target)
        [copied] = read_copy(target)["companies"]
        self.assertEqual(copied, odd)
        self.assertEqual(list(map(type, copied.values())), list(map(type, odd.values())))
        (target / "companies.json").write_text(json_util.dumps([odd]), encoding="utf-8")
        self.assertEqual(find_older(stored(database), read_copy(target)), [])
        self.assertEqual(len(find_older({"companies": [odd | {"real": 5}]}, read_copy(target))), 1)

    def test_the_copy_brings_the_older_records_back(self) -> None:
        """What was converted can be undone."""
        target = self.folder / "copy"
        make_copy(self.older, target)
        self.assertEqual(self.command("--write", "--copy", target), 0, self.command.err)
        self.assertNotEqual(stored(self.older), self.before)
        self.assertEqual(stored(MemoryDatabase(read_copy(target))), self.before)

    def test_the_database_can_go_back_to_a_copy(self) -> None:
        """Only when it is asked to write; what was added since stays."""
        target = self.command.copy()
        self.command("--write", "--copy", target)
        converted = stored(self.older)
        added = self.older.coverLetters.docs[0] | {"_id": self.older.resumes.docs[0]["_id"]}
        added["_id"] = type(added["_id"])()
        self.older.coverLetters.insert_one(added)
        self.older.resumes.docs.pop()
        self.assertEqual(self.command("--go-back", "--copy", target), 0, self.command.err)
        self.assertIn("Changed or deleted since the copy: 13 records.", self.command.out)
        self.assertIn("Added since the copy, and left as they are: 1 record.", self.command.out)
        self.assertIn("Nothing was written to the database.", self.command.out)
        self.assertEqual(self.older.applications.docs, converted["applications"])
        for _ in range(2):
            code = self.command("--go-back", "--copy", target, "--write")
            self.assertEqual(code, 0, self.command.err)
            self.assertIn("holds every record of the copy again.", self.command.out)
        self.assertEqual(self.older.coverLetters.docs.pop(), added)
        self.assertEqual(stored(self.older), self.before)

    def test_being_stopped_while_going_back_leaves_no_gap(self) -> None:
        """A posting says how it was found again before its application stops saying it."""
        target = self.command.copy()
        self.command("--write", "--copy", target)
        replace_one = self.older.applications.replace_one
        for writes in (0, 1, 1):
            calls = iter([None] * writes)

            def stop(*args: Any, calls: Any = calls, **options: Any) -> None:
                if next(calls, KeyboardInterrupt) is KeyboardInterrupt:
                    raise KeyboardInterrupt
                replace_one(*args, **options)

            with patch.object(self.older.applications, "replace_one", stop):
                self.assertEqual(self.command("--go-back", "--copy", target, "--write"), 130)
            for posting in self.older.jobPostings.docs:
                self.assertIn("source", posting)
        with patch("scripts.update_database.put_back"):
            self.assertEqual(self.command("--go-back", "--copy", target, "--write"), 1)
        self.assertIn("changed again meanwhile. Close the app", self.command.err)
        self.command("--go-back", "--copy", target, "--write")
        self.assertEqual(stored(self.older), self.before)

    def test_a_report_can_be_about_a_copy(self) -> None:
        """Then nothing connects to the database."""
        target = self.folder / "copy"
        make_copy(self.older, target)
        self.command.database = None
        self.assertEqual(self.command("--from-copy", target), 0, self.command.err)
        self.assertIn("13 records can be converted", self.command.out)

    def test_a_copy_that_cannot_undo_the_change_is_refused(self) -> None:
        """It has to be there, complete, readable and as the records are now."""
        def damage(target: Path) -> None:
            file = target / "resumes.json"
            file.write_bytes(file.read_bytes()[:-40])

        def hold_no_list(target: Path) -> None:
            (target / "resumes.json").write_text('{"a": 1}', encoding="utf-8")

        def lack_a_record(target: Path) -> None:
            file = target / "applications.json"
            file.write_text(
                json_util.dumps(self.before["applications"][1:]), encoding="utf-8"
            )

        def lack_a_collection(target: Path) -> None:
            (target / "jobPostings.json").unlink()

        def be_older(target: Path) -> None:
            file = target / "applications.json"
            text = file.read_text(encoding="utf-8")
            file.write_text(text.replace("By email.", "By mail."), encoding="utf-8")

        def be_empty(target: Path) -> None:
            for file in target.iterdir():
                file.unlink()

        for change, reason in (
            (damage, "The copy is damaged: .*resumes.json cannot be read to its end."),
            (hold_no_list, "holds no list of records."),
            (lack_a_record, "is not complete: it lacks 1 of 3 records in applications. Make a new"),
            (lack_a_collection, "is not complete: it lacks 3 of 3 records in jobPostings"),
            (be_older, "is too old: 2 records in applications that would be written changed"),
            (be_empty, "holds no copy of the database"),
        ):
            with self.subTest(change.__name__):
                target = self.command.copy()
                change(target)
                self.assert_refused(reason, "--write", "--copy", target)
        self.assert_refused("There is no copy", "--write", "--copy", self.folder / "nowhere")

    def test_an_old_copy_of_what_did_not_change_is_good_enough(self) -> None:
        """A record that is not written can be newer than its copy."""
        target = self.command.copy()
        self.assertEqual(self.command("--write", "--copy", target), 0, self.command.err)
        letter = self.older.coverLetters.docs[0]
        letter["finalOutput"]["pdfUrl"] = None
        self.older.applications.docs[0]["notes"] = "Newer."
        letters = target / "coverLetters.json"
        letters.write_text(json_util.dumps([letter]), encoding="utf-8")
        self.assertEqual(self.command("--write", "--copy", target), 0, self.command.err)
        self.assertEqual(letter["finalOutput"]["pdfUrl"], "")

    def test_private_files_stay_out_of_repositories(self) -> None:
        """What nobody may publish is not written where Git could find it."""
        (self.folder / ".git").mkdir()
        inside = self.folder / "deeper"
        inside.mkdir()
        for option in ("--make-copy", "--report", "--questions"):
            with self.subTest(option):
                self.assert_refused("is inside the repository", option, inside / "new")
                self.assertEqual(list(inside.iterdir()), [])

    def test_nothing_is_replaced(self) -> None:
        """A file or a folder that is there already keeps its content."""
        taken = self.folder / "taken"
        taken.write_text("mine", encoding="utf-8")
        for option in ("--make-copy", "--report", "--questions"):
            with self.subTest(option):
                self.assert_refused("There is already something at", option, taken)
                self.assert_refused("There is no folder", option, self.folder / "no" / "file")
        self.assertEqual(taken.read_text(encoding="utf-8"), "mine")
        with patch("scripts.database_update.copies.write_new_file", return_value=None):
            self.assert_refused("There is already something", "--report", self.folder / "new")

    def test_a_copy_that_was_stopped_is_none(self) -> None:
        """Its folder gets its name when it is complete, and what is left is cleared."""
        target = self.folder / "copy"
        with patch(
            "scripts.database_update.copies.write_file", side_effect=OSError(28, "No space left")
        ):
            self.assert_refused("No space left", "--make-copy", target)
        self.assertEqual(list(self.folder.iterdir()), [])
        with patch("scripts.database_update.copies.read_copy", return_value={
            name: [] for name in self.before
        }):  # fmt: skip
            self.assert_refused("differs from the database", "--make-copy", target)
        self.assertEqual(list(self.folder.iterdir()), [])


class ReportFileTest(FilesTest):
    """The report and the questions hold private data."""

    def test_they_are_for_their_owner_alone(self) -> None:
        """Whatever files usually get."""
        self.older.resumes.docs[0]["finalOutput"]["rawLatexCode"] = ""
        report, questions = self.folder / "report.txt", self.folder / "questions.json"
        before = os.umask(0o022)
        try:
            code = self.command("--report", report, "--questions", questions)
            self.assertEqual(os.umask(0o022), 0o022, "the setting of the process is back")
        finally:
            os.umask(before)
        self.assertEqual(code, 0, self.command.err)
        for file in (report, questions):
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
        self.assertIn("Every record that changes", report.read_text(encoding="utf-8"))
        self.assertNotIn("Every record that changes", self.command.out)
        self.assertIn("1 question is left. The report is in", self.command.out)
        self.assertIn("Write the answers into", self.command.out)

    def test_no_question_needs_no_file(self) -> None:
        """An empty file would only raise the question what to do with it."""
        questions = self.folder / "questions.json"
        self.assertEqual(self.command("--questions", questions), 0)
        self.assertFalse(questions.exists())
        self.assertIn("There is no question", self.command.out)


class AnswersTest(FilesTest):
    """The file with the answers is read strictly."""

    def test_the_file_with_the_questions_can_be_filled_in(self) -> None:
        """Everything but the answer stays as it was, and an open question is asked again."""
        self.older.jobPostings.docs[0]["status"] = "lost"
        self.older.jobPostings.docs[1]["mood"] = "good"
        path = self.folder / "questions.json"
        self.command("--questions", path)
        content = json.loads(path.read_text(encoding="utf-8"))
        self.assertIn("Replace null", content["how"])
        self.assertEqual([one["answer"] for one in content["questions"]], [None, None])
        self.assertEqual(self.command("--answers", path), 0, self.command.err)
        self.assertIn("Questions (2)", self.command.out)
        next(one for one in content["questions"] if "choices" in one and "open" in one["choices"])[
            "answer"
        ] = "open"
        path.write_text(json.dumps(content), encoding="utf-8")
        self.command("--answers", path)
        self.assertIn("Questions (1)", self.command.out)

    def test_a_file_that_is_not_as_it_was_written_is_refused(self) -> None:
        """A mistake while filling it in is said, and nothing is converted."""
        one = '{"id": "a", "answer": "b"}'
        for content, reason in (
            ("{", "Expecting"),
            ("[]", 'needs its list of "questions"'),
            ('{"questions": []', "Expecting"),
            ('{"questions": {}}', 'needs its list of "questions"'),
            ('{"questions": [], "more": 1}', "nothing else"),
            ('{"questions": ["a"]}', 'needs its "id" and its "answer"'),
            ('{"questions": [{"id": 1, "answer": 1}]}', 'needs its "id"'),
            ('{"questions": [{"id": "a"}]}', 'and its "answer"'),
            ('{"questions": [{"id": "a", "answer": 1, "b": 2}]}', '"b" does not belong'),
            (f'{{"questions": [{one}, {one}]}}', '"a" is there twice'),
            ('{"questions": [{"id": "a", "answer": 1, "answer": 2}]}', '"answer" is there twice'),
            ('{"questions": [{"id": "a", "answer": NaN}]}', "NaN is not a value"),
            ("\udcff", "cannot be used"),
        ):
            with self.subTest(content):
                path = self.folder / "answers.json"
                path.write_text(content, encoding="utf-8", errors="surrogateescape")
                options = ("--write", "--copy", self.command.copy(), "--answers", path)
                self.assert_refused(reason, *options)
        self.assert_refused("No such file", "--answers", self.folder / "nowhere.json")
        with (
            patch("scripts.database_update.questions._MAX_BYTES", 0),
            self.assertRaisesRegex(UpdateError, "it is too large"),
        ):
            read_answers(path)


class OptionsTest(unittest.TestCase):
    """What is asked for has to fit together."""

    def test_options_that_exclude_each_other_are_refused(self) -> None:
        """Nothing connects to a database for them."""
        opened = MagicMock()
        for options, reason in (
            (("--write",), "--write needs --copy"),
            (("--copy", "a"), "--copy is only for --write and --go-back"),
            (("--go-back",), "--go-back needs --copy"),
            (("--go-back", "--copy", "a", "--report", "b"), "takes no other option but --write"),
            (("--write", "--copy", "a", "--from-copy", "b"), "without --from-copy"),
            (("--make-copy", "a", "--report", "b"), "without any other option"),
            (("--delete",), "unrecognized arguments"),
        ):
            err = io.StringIO()
            with (
                self.subTest(options),
                self.assertRaises(SystemExit) as stopped,
                contextlib.redirect_stderr(err),
            ):
                main(options, open_database=opened)
            self.assertEqual(stopped.exception.code, 2)
            self.assertIn(reason, err.getvalue())
        opened.assert_not_called()

    def test_it_reads_the_database_of_the_app(self) -> None:
        """Its settings say which one, and the command says its name."""
        out = io.StringIO()
        with (
            patch("scripts.update_database.DatabaseClient") as client,
            contextlib.redirect_stdout(out),
        ):
            client.return_value.db = FakeDB(professionals=[])
            self.assertEqual(main([]), 0)
        client.assert_called_once_with()
        client.return_value.client.close.assert_called_once_with()
        self.assertIn('Reading the database "', out.getvalue())
        self.assertNotIn("mongodb", out.getvalue())
