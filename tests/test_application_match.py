"""The match of an application: how it is checked, stored in one write, read and outdated."""

from __future__ import annotations

import datetime
import threading
import unittest
from collections.abc import Callable
from contextlib import AbstractContextManager
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import uvicorn

from src.api.app import create_app
from src.api.application_routes import MATCH_STOPPED
from src.api.service import DocumentStudioService
from src.db.applications import (
    NO_POSTING_TEXT,
    NO_STANDARD_FORM,
    NOT_FOUND,
    NOTHING_TO_COMPARE,
)
from src.utils.match_career import read_career
from src.utils.match_check import UNCLEAR_ANSWER
from src.utils.running_work import RunningWork
from tests.shared_fixtures import JsonStubAgent, StubAgent, matched_profile
from tests.test_applications import ApplicationsTest

BRIEF = {
    "requirements": ["A master's degree", "Python", "10 years at sea"],
    "preferred": ["Chess"],
    "tools": ["C#"],
    "responsibilities": ["Build a compiler", "Join the daily meeting"],
    "conditions": ["Starts in September 2027", "A salary"],
}
ANSWER = [
    {"line": 1, "verdict": "partly", "refs": ["edu-1"], "note": "You are still studying for it."},
    {"line": 2, "verdict": "met", "refs": ["skill-2"], "note": "It is one of your skills."},
    {"line": 3, "verdict": "missing", "refs": [], "note": "You name no work at sea."},
    {"line": 4, "verdict": "met", "refs": ["int-1"], "note": "You play tournaments."},
    {"line": 5, "verdict": "met", "refs": ["focus-1"], "note": "Compilers are a focus of yours."},
    {"line": 6, "verdict": "not_about_the_work", "refs": [], "note": "It names no field."},
    {"line": 7, "verdict": "missing", "refs": ["answer-1"], "note": "You can start in July 2027."},
    {"line": 8, "verdict": "only_you", "refs": [], "note": "Only you know what you expect."},
]


def _answering(agent: Any) -> AbstractContextManager[Any]:
    return patch("src.utils.structured_llm.AgentFactory.create_agent", return_value=agent)


class ActingAgent(JsonStubAgent):
    """A model during whose answer something else happens."""

    def __init__(self, act: Callable[[], Any]) -> None:
        super().__init__({"lines": ANSWER})
        self.act = act

    def generate(self, *args: Any, **kwargs: Any) -> str:
        """Answer after the other thing has happened."""
        self.act()
        return super().generate(*args, **kwargs)


class MatchTest(ApplicationsTest):
    """One application whose posting is in its standard form."""

    def setUp(self) -> None:
        super().setUp()
        self.profile = self.db.professionals.docs[0]
        self.profile.update({**matched_profile(), "_id": self.owner})
        _, told = self.save_document(
            context={
                "description": "The posting.",
                "answers": [{"question": "Preferred Start Date", "answer": "July 2027"}],
            }
        )
        self.url = f"/api/applications/{told['id']}/match"
        self.application = self.db.applications.docs[0]
        self.posting = self.db.jobPostings.docs[0]
        self.posting["brief"] = dict(BRIEF)

    def check(self, agent: Any = None) -> Any:
        """Ask for the match while a model gives this answer."""
        with _answering(agent or JsonStubAgent({"lines": ANSWER})):
            return self.client.post(self.url, json={"provider": "ollama"})

    def match(self) -> dict[str, Any]:
        """What the list shows."""
        return self.listed()[0]["match"]


class FirstFitTest(MatchTest):
    """What the app works out without a model, as long as none has compared the posting."""

    def setUp(self) -> None:
        super().setUp()
        self.posting["title"] = "Compiler Intern"
        self.posting["description"] = (
            "You will write compilers in Python and Rust, and test them with Docker. "
            "You are pursuing a PhD."
        )

    def first_fit(self) -> Any:
        """What the list shows."""
        return self.listed()[0]["first_fit"]

    def test_it_is_there_until_a_model_has_compared(self) -> None:
        """The same number as in the Job Digest, with its reasons, and nothing is stored."""
        writes = self.db.applications.writes
        fit = self.first_fit()
        field, skills = fit["parts"]
        self.assertEqual((fit["score"], fit["level"]), (67, "good"))
        self.assertEqual((field["percent"], field["share"]), (100, 50))
        self.assertEqual((skills["percent"], skills["share"]), (33, 50))
        self.assertEqual((skills["met"], skills["missing"]), (["Python"], ["Rust", "Docker"]))
        self.assertEqual(fit["notes"], ["Asks for a PhD, or for studies that lead to one."])
        self.assertEqual(self.db.applications.writes, writes)

        self.assertEqual(self.check().status_code, 200)
        self.assertIsNone(self.first_fit())
        # A match of an older method has no number any more.
        self.application["matchScore"]["methodVersion"] = -1
        self.assertEqual(self.first_fit(), fit)

    def test_it_follows_what_the_person_looks_for(self) -> None:
        """The fields of the Job Digest count, once they are chosen."""
        self.db.jobDigests.docs.append({"_id": self.owner, "settings": {"fields": ["finance"]}})
        field = self.first_fit()["parts"][0]
        self.assertEqual((field["percent"], field["met"]), (0, []))

    def test_only_the_tools_count_without_a_wish(self) -> None:
        """Nobody has to look for a field, and too few tools give no number then."""
        self.profile["focusAreas"] = []
        fit = self.first_fit()
        field, skills = fit["parts"]
        self.assertEqual((fit["score"], field["percent"], skills["share"]), (33, None, 100))
        self.assertIn("you chose no field in the Job Digest", field["reason"])
        self.posting["description"] = "You will write compilers in Python."
        self.assertIsNone(self.first_fit())

    def test_there_is_none_without_a_posting(self) -> None:
        """An event, or a posting without its text, has nothing to count."""
        self.posting["status"] = "none"
        self.assertIsNone(self.first_fit())
        self.posting.update({"status": "open", "description": " "})
        self.assertIsNone(self.first_fit())


class CheckingTest(MatchTest):
    """Asking for a match."""

    def test_the_match_is_stored_with_every_reason(self) -> None:
        """One object, whose parts are worked out from its lines."""
        self.assertIsNone(self.match())
        changed_at = self.application["updatedAt"]
        writes = self.db.applications.writes
        response = self.check()
        self.assertEqual(response.status_code, 200, response.text)
        match = response.json()["match"]
        self.assertEqual((match["score"], match["level"], match["outdated"]), (74, "good", ""))
        asked, work = match["parts"]
        self.assertEqual(
            [asked[key] for key in ("name", "points", "max_points", "percent", "share", "reason")],
            ["asked", 5.0, 8, 63, 70, ""],
        )
        self.assertEqual((work["percent"], work["share"], len(work["lines"])), (100, 30, 2))
        self.assertEqual([line["verdict"] for line in match["conditions"]], ["missing", "only_you"])
        self.assertEqual(
            match["conditions"][0],
            {
                "text": "Starts in September 2027", "kind": "condition", "verdict": "missing",
                "proof": [
                    {"section": "answers", "id": "", "title": "Preferred Start Date: July 2027"}
                ],
                "note": "You can start in July 2027.",
            },
        )  # fmt: skip

        self.assertEqual(self.db.applications.writes, writes + 1, "one write")
        stored = self.application["matchScore"]
        self.assertEqual(
            set(stored), {"score", "lines", "methodVersion", "basis", "checkedAt"}
        )
        self.assertEqual(
            stored["lines"][1],
            {
                "text": "Python", "kind": "required", "verdict": "met",
                "proof": [{"section": "skills", "id": "sk-2", "title": "Python"}],
                "note": "It is one of your skills.",
            },
        )  # fmt: skip
        self.assertEqual(self.application["updatedAt"], changed_at)
        self.assertEqual(self.match(), match)

    def test_what_has_to_be_done_first_is_said(self) -> None:
        """No model is asked when there is nothing to compare."""
        for posting, problem in (
            ({"brief": {}}, NO_STANDARD_FORM),
            ({"brief": None, "description": ""}, NO_POSTING_TEXT),
            ({"status": "none", "brief": BRIEF}, NOTHING_TO_COMPARE),
        ):
            self.posting.update(posting)
            agent = StubAgent("")
            response = self.check(agent)
            self.assertEqual((response.status_code, response.json()["detail"]), (422, problem))
            self.assertEqual(agent.calls, [])

    def test_an_application_that_is_not_there(self) -> None:
        """Neither one that never was, nor one of somebody else."""
        self.url = "/api/applications/6a997dee4142bcbd49a90bc4/match"
        self.assertEqual(self.check().status_code, 404)

    def test_a_wrong_answer_stores_nothing(self) -> None:
        """The match that was there stays, and the sentence has no technical details."""
        self.check()
        stored = dict(self.application["matchScore"])
        for answer, problem in (
            ('{"lines": [{"line": 1, "verd', "The model's answer could not be read. Try again."),
            ('{"lines": []}', UNCLEAR_ANSWER),
            ("", "The model returned an empty answer. Try again."),
        ):
            response = self.check(StubAgent(answer))
            self.assertEqual((response.status_code, response.json()["detail"]), (502, problem))
        self.assertEqual(self.application["matchScore"], stored)

    def test_an_application_deleted_meanwhile_is_not_brought_back(self) -> None:
        """The check says so, also when it goes right before the write."""
        update_one = self.db.applications.update_one

        def delete_first(*args: Any) -> Any:
            self.db.applications.docs.clear()
            return update_one(*args)

        with patch.object(self.db.applications, "update_one", side_effect=delete_first):
            response = self.check()
        self.assertEqual((response.status_code, response.json()["detail"]), (404, NOT_FOUND))
        self.assertEqual(self.db.applications.docs, [])

    def test_an_application_deleted_while_the_model_works(self) -> None:
        """Nothing is written."""
        response = self.check(ActingAgent(self.db.applications.docs.clear))
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.db.applications.docs, [])

    def test_a_change_saved_while_the_model_works_shows(self) -> None:
        """The answer is about the posting as it was, which is said right away."""

        def change() -> None:
            self.posting["brief"] = {**BRIEF, "requirements": ["Java"]}

        match = self.check(ActingAgent(change)).json()["match"]
        self.assertEqual((match["score"], match["outdated"]), (74, "changed"))


class StoppingTest(MatchTest):
    """A check can end at any moment, and then nothing is stored."""

    def test_nothing_is_stored_for_a_page_that_is_gone(self) -> None:
        """Stop closes the connection."""
        gone = AsyncMock(return_value=True)
        with patch("starlette.requests.Request.is_disconnected", gone):
            response = self.check()
        self.assertEqual((response.status_code, response.json()["detail"]), (503, MATCH_STOPPED))
        self.assertNotIn("matchScore", self.application)

    def test_nothing_is_stored_while_the_service_leaves(self) -> None:
        """The run ends before its write."""
        work = RunningWork()
        with patch("src.utils.running_work.WORK", work):
            response = self.check(ActingAgent(work.leave))
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("matchScore", self.application)

    def test_a_connection_that_is_closed_is_noticed(self) -> None:
        """With a real server: the page leaves while the model works."""
        asked, left = threading.Event(), threading.Event()

        def wait() -> None:
            asked.set()
            left.wait(30)

        api = create_app(DocumentStudioService(db_factory=lambda: self.db_client))
        server = uvicorn.Server(uvicorn.Config(api, host="127.0.0.1", port=0, log_level="critical"))
        thread = threading.Thread(target=server.run)
        with _answering(ActingAgent(wait)):
            thread.start()
            while not server.started:
                thread.join(0.01)
            port = server.servers[0].sockets[0].getsockname()[1]
            with self.assertRaises(httpx.ReadTimeout):
                httpx.post(
                    f"http://127.0.0.1:{port}{self.url}", json={"provider": "ollama"}, timeout=0.5
                )
            self.assertTrue(asked.is_set())
            left.set()
            server.should_exit = True
            thread.join(30)
        self.assertFalse(thread.is_alive())
        self.assertNotIn("matchScore", self.application)

    def test_a_failed_write_leaves_what_was_there(self) -> None:
        """A power cut before the only write changes nothing, and it can be done again."""
        with (
            patch.object(self.db.applications, "update_one", side_effect=RuntimeError("cut")),
            self.assertRaises(RuntimeError),
        ):
            self.check()
        self.assertIsNone(self.match())
        self.assertEqual(self.check().json()["match"]["score"], 74)


class ReadingTest(MatchTest):
    """What the list says about a stored match."""

    def setUp(self) -> None:
        super().setUp()
        self.assertEqual(self.check().status_code, 200)

    def test_it_is_outdated_once_something_that_was_compared_changes(self) -> None:
        """The posting, an entry, a focus area, an answer or the place."""
        changes: tuple[Callable[[], Any], ...] = (
            lambda: self.posting.update(brief={**BRIEF, "requirements": ["Java"]}),
            lambda: self.profile.update(projects=[]),
            lambda: self.profile["focusAreas"][0].update(title={"en": "Robots"}),
            lambda: self.profile["focusAreas"][0]["metadata"].update(isActive=False),
            lambda: self.application["answeredQuestions"][0].update(answer="September 2027"),
            lambda: self.profile.update(location={"en": "Lyon, France"}),
        )
        for change in changes:
            self.assertEqual(self.match()["outdated"], "")
            change()
            match = self.match()
            self.assertEqual((match["outdated"], match["score"]), ("changed", 74))
            self.setUp()

    def test_what_was_not_compared_does_not_outdate_it(self) -> None:
        """A new day, a note, a step or another order of the entries."""
        self.application["notes"] = "I met them."
        self.profile["skills"].reverse()
        self.profile["contact"]["phone"] = "+33 1 23 45 67 89"
        later = datetime.datetime(2027, 3, 1, tzinfo=datetime.UTC)
        with patch("src.db.applications.local_now", return_value=later):
            self.assertEqual(self.match()["outdated"], "")

    def test_another_method_shows_no_number(self) -> None:
        """Two methods are never compared."""
        self.application["matchScore"]["methodVersion"] = 2
        match = self.match()
        self.assertEqual((match["score"], match["level"], match["parts"]), (None, None, []))
        self.assertEqual(match["outdated"], "method")

    def test_what_cannot_be_read_counts_as_not_checked(self) -> None:
        """It hides neither the application nor the others."""
        stored = dict(self.application["matchScore"])
        lines = stored["lines"]
        unreadable: tuple[Any, ...] = (
            None, "72%", 72, [], {}, {**stored, "checkedAt": None}, {**stored, "score": 99},
            {**stored, "score": None}, {**stored, "lines": None}, {**stored, "lines": lines[1:]},
            {**stored, "lines": [*lines, "Python"]}, {**stored, "methodVersion": "1"},
            {**stored, "lines": [{**lines[0], "verdict": "certainly"}, *lines[1:]]},
            {**stored, "lines": [{**lines[0], "proof": "edu-1"}, *lines[1:]]},
        )  # fmt: skip
        for broken in unreadable:
            self.application["matchScore"] = broken
            (listed,) = self.listed()
            self.assertIsNone(listed["match"], broken)

    def test_an_event_shows_no_match(self) -> None:
        """A handout answers no posting."""
        self.posting["status"] = "none"
        self.assertIsNone(self.match())

    def test_the_career_is_read_once_for_a_list(self) -> None:
        """And not at all when nothing was checked."""
        self.save_document(company="Globex")
        self.db.applications.docs[1]["matchScore"] = self.application["matchScore"]
        with patch("src.db.applications.read_career", wraps=read_career) as read:
            self.assertEqual(len([one for one in self.listed() if one["match"]]), 2)
            self.assertEqual(read.call_count, 1)
            for application in self.db.applications.docs:
                application.pop("matchScore")
            self.listed()
            self.assertEqual(read.call_count, 1)

    def test_why_a_part_does_not_count(self) -> None:
        """The details say it instead of showing a number for it."""
        cases: tuple[tuple[dict[str, Any], bool, list[str]], ...] = (
            ({"requirements": ["A", "B", "C"], "team": ["D"]}, False, ["", "no_focus_areas"]),
            ({"requirements": ["A", "B", "C"]}, True, ["", "nothing_said"]),
            ({"requirements": ["A", "B", "C"], "team": ["D"]}, True, ["", "nothing_counts"]),
            ({"requirements": ["A"], "team": ["D"]}, True, ["too_few", "nothing_counts"]),
        )
        areas = self.profile["focusAreas"]
        for brief, has_areas, reasons in cases:
            self.posting["brief"] = brief
            self.profile["focusAreas"] = areas if has_areas else []
            count = len(brief["requirements"])
            lines = [{"line": n + 1, "verdict": "missing"} for n in range(count)]
            lines.append({"line": count + 1, "verdict": "not_about_the_work"})
            match = self.check(JsonStubAgent({"lines": lines})).json()["match"]
            self.assertEqual([part["reason"] for part in match["parts"]], reasons)
            self.assertEqual(match["score"], 0 if count == 3 else None)

    def test_a_part_that_would_count_without_a_number_gives_no_reason(self) -> None:
        """The posting asks for too little, whatever it says about the work."""
        self.posting["brief"] = {"requirements": ["A"], "responsibilities": ["B"]}
        lines = [{"line": 1, "verdict": "missing"}, {"line": 2, "verdict": "missing"}]
        match = self.check(JsonStubAgent({"lines": lines})).json()["match"]
        self.assertEqual([part["reason"] for part in match["parts"]], ["too_few", ""])


if __name__ == "__main__":
    unittest.main()
