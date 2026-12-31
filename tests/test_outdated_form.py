"""A standard form that is out of date, because the text of its posting was changed."""

from __future__ import annotations

import unittest
from functools import partial
from typing import Any, ClassVar
from unittest.mock import AsyncMock, patch

from bson.objectid import ObjectId

from src.api.application_routes import ENGLISH_STOPPED
from src.db.applications import FORM_NOT_REPLACED
from src.utils.english_texts import basis_of
from src.utils.running_work import RunningWork
from tests.shared_fixtures import JsonStubAgent
from tests.test_applications import POSTING, ApplicationsTest


class FormTest(ApplicationsTest):
    """An application whose posting is in its standard form."""

    TEXT = "Build engines.\nIn Paris."
    BRIEF: ClassVar = {"summary": ["A job on engines."]}

    def setUp(self) -> None:
        super().setUp()
        _, told = self.save_document(context={"description": self.TEXT})
        self.url = f"/api/applications/{told['id']}"
        self.posting = self.db.jobPostings.docs[0]
        self.posting.update(brief=dict(self.BRIEF), briefBasis=basis_of(self.TEXT))

    def edit(self, description: str, **more: Any) -> dict[str, Any]:
        """The posting after its text was saved with the form for it."""
        response = self.client.put(
            f"{self.url}/posting", json={**POSTING, "description": description, **more}
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["posting"]

    def draft(self, agent: JsonStubAgent, **request: Any) -> Any:
        """What the service answers while a model writes this."""
        with patch("src.utils.structured_llm.AgentFactory.create_agent", return_value=agent):
            return self.client.post(
                f"{self.url}/suggestions", json={"provider": "ollama", **request}
            )


class SortedFormTest(FormTest):
    """What stands in the place of a form that no model has written."""

    def test_a_posting_that_no_model_has_read_is_sorted(self) -> None:
        """In its own words, only in the answer, and only as long as there is no form."""
        text = "Your missions\n- Build engines\nYour profile\n- Patience"
        shown = self.edit(text, brief={})
        self.assertEqual(
            [(part["part"], [line["text"] for line in part["lines"]]) for part in shown["form"]],
            [("responsibilities", ["Build engines"]), ("requirements", ["Patience"])],
        )
        self.assertNotIn("form", self.db.jobPostings.docs[0])
        self.assertEqual(self.edit(text, brief=self.BRIEF)["form"], [])


class OutdatedFormTest(FormTest):
    """Whether the standard form of a posting still belongs to its text."""

    def test_a_new_text_leaves_the_form_and_makes_it_out_of_date(self) -> None:
        """Whether the form comes back as it was or not at all."""
        self.assertFalse(self.listed()[0]["posting"]["is_brief_outdated"])
        for more in ({}, {"brief": None}, {"brief": self.BRIEF}):
            with self.subTest(more):
                writes = self.db.jobPostings.writes
                posting = self.edit("Sell engines.", **more)
                self.assertEqual(posting["brief"]["summary"], self.BRIEF["summary"])
                self.assertTrue(posting["is_brief_outdated"])
                self.assertEqual(self.db.jobPostings.writes, writes + 1, "one write")
                self.assertTrue(self.listed()[0]["posting"]["is_brief_outdated"])
                self.assertFalse(self.edit(self.TEXT, **more)["is_brief_outdated"], "back again")

    def test_what_nobody_sees_changes_nothing(self) -> None:
        """Nor does anything else about the job."""
        for text in ("  Build engines.  \r\nIn Paris.\n\n", self.TEXT):
            posting = self.edit(text, title="Another title", status="closed")
            self.assertFalse(posting["is_brief_outdated"])

    def test_a_form_corrected_by_hand_belongs_to_the_text_of_that_moment(self) -> None:
        """Together with the text, or afterwards."""
        mine = {"summary": ["A job in sales."]}
        self.assertFalse(self.edit("Sell engines.", brief=mine)["is_brief_outdated"])
        self.assertTrue(self.edit("Sell cars.")["is_brief_outdated"])
        mine = {"summary": ["A job with cars."]}
        self.assertFalse(self.edit("Sell cars.", brief=mine)["is_brief_outdated"])
        self.assertEqual(self.posting["brief"], mine)
        self.assertEqual(self.posting["briefBasis"], basis_of("Sell cars."))

    def test_an_older_form_says_nothing(self) -> None:
        """Nobody knows what it was written from, and nothing is guessed."""
        del self.posting["briefBasis"]
        self.assertFalse(self.edit("Sell engines.")["is_brief_outdated"])
        self.assertNotIn("briefBasis", self.posting)

    def test_without_a_text_there_is_nothing_it_differs_from(self) -> None:
        """Until there is one again, also when a document brings it."""
        self.assertFalse(self.edit("")["is_brief_outdated"])
        self.assertFalse(self.edit(self.TEXT)["is_brief_outdated"])
        self.edit("")
        self.save_document("cover_letter", context={"description": "Sell engines."})
        self.assertEqual(self.posting["description"], "Sell engines.")
        self.assertTrue(self.listed()[0]["posting"]["is_brief_outdated"])

    def test_an_event_has_no_form_that_could_be_out_of_date(self) -> None:
        """Its text is shown as notes."""
        self.assertFalse(self.edit("Met Grace.", status="none")["is_brief_outdated"])

    def test_a_text_changed_while_the_model_works_shows(self) -> None:
        """The form is about the text that the model has read."""
        self.posting.update(brief=None, briefBasis=None)
        draft = self.draft(JsonStubAgent({"brief": self.BRIEF})).json()
        self.edit("Sell engines.")
        posting = self.client.put(f"{self.url}/english", json=draft).json()["posting"]
        self.assertEqual(posting["brief"]["summary"], self.BRIEF["summary"])
        self.assertTrue(posting["is_brief_outdated"])
        self.assertEqual(self.posting["briefBasis"], basis_of(self.TEXT))

    def test_applications_for_one_posting_say_the_same(self) -> None:
        """It is a fact about the posting."""
        first = self.db.applications.docs[0]
        self.db.applications.insert_one({**first, "_id": ObjectId()})
        self.edit("Sell engines.")
        self.assertEqual([app["posting"]["is_brief_outdated"] for app in self.listed()], [True] * 2)

    def test_it_can_still_fit(self) -> None:
        """After a corrected typo: the form stays, and only for the text that somebody looked at."""
        self.assertEqual(self.listed()[0]["posting"]["text_basis"], "", "it fits already")
        seen = self.edit("Build engines!\nIn Paris.")
        answer = {
            "brief": seen["brief"],
            "brief_basis": seen["text_basis"],
            "replaces": seen["form_hash"],
        }
        self.edit("Sell engines.")
        refused = self.client.put(f"{self.url}/english", json=answer)
        self.assertEqual(refused.status_code, 409)
        self.assertIn("stays as it is", refused.json()["detail"])
        self.assertEqual(self.posting["briefBasis"], basis_of(self.TEXT))

        self.edit("Build engines!\nIn Paris.")
        kept = self.client.put(f"{self.url}/english", json=answer).json()["posting"]
        self.assertEqual((kept["is_brief_outdated"], kept["brief"]), (False, seen["brief"]))
        self.assertEqual(self.posting["brief"], self.BRIEF)
        self.assertTrue(self.edit("Sell engines.")["is_brief_outdated"], "a new text counts again")

    def test_a_new_application_brings_both_or_neither(self) -> None:
        """Entered by hand with its form, or with a posting that a stopped save has left."""
        entered = {
            "posting": {**POSTING, "title": "Pilot", "description": "Fly.", "brief": self.BRIEF},
            "step": {"stage": "preparation", "state": "to_do"},
        }
        self.assertEqual(self.client.post("/api/applications", json=entered).status_code, 200)
        self.assertEqual(self.db.jobPostings.docs[1]["briefBasis"], basis_of("Fly."))

        self.db.applications.docs.clear()
        self.save_document(context={"description": "Sell engines."})
        self.assertFalse({"brief", "briefBasis"} & set(self.posting), "both are gone")
        self.assertEqual(len(self.db.jobPostings.docs), 2, "the same posting")


class RenewedFormTest(FormTest):
    """A model writes the form again, and it replaces the one it was asked for only."""

    NEW: ClassVar = {"summary": ["A job in sales."], "tools": ["Excel"]}

    def setUp(self) -> None:
        super().setUp()
        self.edit("Sell engines.")
        self.db.applications.docs[0]["notes"] = "Rappeler Grace au sujet de la date du stage."
        self.before = dict(self.posting)

    def renew(self, agent: JsonStubAgent | None = None) -> Any:
        """Ask for the form once more."""
        return self.draft(agent or JsonStubAgent({"brief": self.NEW}), renews_form=True)

    def store(self, draft: dict[str, Any]) -> Any:
        """What the page does with the answer."""
        return self.client.put(f"{self.url}/english", json=draft)

    def assert_refused(self, response: Any) -> None:
        """The person is told, and what is stored is what was there."""
        told = (response.status_code, response.json()["detail"])
        self.assertEqual(told, (409, FORM_NOT_REPLACED))

    def test_the_form_is_written_from_the_text_that_is_there_now(self) -> None:
        """In one write, and everything else waits for its own button."""
        agent = JsonStubAgent({"brief": self.NEW})
        draft = self.renew(agent).json()
        self.assertIn("Sell engines.", agent.prompt)
        self.assertNotIn("Rappeler Grace", agent.prompt)
        self.assertEqual(draft["texts"], [])
        self.assertEqual(self.posting, self.before, "only a draft")

        changed_at = self.db.applications.docs[0]["updatedAt"]
        writes = (self.db.jobPostings.writes, self.db.applications.writes)
        application = self.store(draft).json()
        self.assertEqual(application["posting"]["brief"]["summary"], self.NEW["summary"])
        self.assertFalse(application["posting"]["is_brief_outdated"])
        self.assertTrue(application["needs_english"], "the notes")
        self.assertEqual(self.posting["brief"], self.NEW)
        self.assertEqual(self.posting["briefBasis"], basis_of("Sell engines."))
        self.assertEqual(
            (self.db.jobPostings.writes, self.db.applications.writes), (writes[0] + 1, writes[1])
        )
        self.assertEqual(self.db.applications.docs[0]["updatedAt"], changed_at)

    def test_nothing_that_changed_meanwhile_is_overwritten(self) -> None:
        """Neither the text nor the form, whoever changed it."""
        mine = {"summary": ["A job of mine."]}
        for change in ({"description": "Sell cars."}, {"brief": mine}, {"brief": None}):
            with self.subTest(change):
                self.posting.update(self.before)
                draft = self.renew().json()
                self.posting.update(change)
                self.assert_refused(self.store(draft))
                self.assertEqual(self.posting, {**self.before, **change})

    def test_a_change_right_before_the_write_is_noticed_by_it(self) -> None:
        """Reading and writing are two steps, and the second one compares again."""
        draft = self.renew().json()
        update_one = self.db.jobPostings.update_one
        for change in ({"description": "Sell cars."}, {"brief": {"summary": ["Mine."]}}):
            with self.subTest(change):
                self.posting.update(self.before)

                def change_first(now: dict[str, Any], *args: Any) -> Any:
                    self.posting.update(now)
                    return update_one(*args)

                write = partial(change_first, change)
                with patch.object(self.db.jobPostings, "update_one", side_effect=write):
                    self.assert_refused(self.store(draft))
                self.assertEqual(self.posting, {**self.before, **change})

    def test_what_nobody_sees_is_no_change(self) -> None:
        """An empty line at the end of the text does not cost the answer of the model."""
        draft = self.renew().json()
        self.posting["description"] = "Sell engines. \r\n"
        self.assertFalse(self.store(draft).json()["posting"]["is_brief_outdated"])

    def test_a_posting_that_has_no_text_any_more_is_not_asked_for(self) -> None:
        """No model is paid for it."""
        for change in ({"description": ""}, {"status": "none"}):
            self.posting.update({**self.before, **change})
            agent = JsonStubAgent({"brief": self.NEW})
            self.assert_refused(self.renew(agent))
            self.assertEqual(agent.calls, [])

    def test_a_form_that_is_gone_is_written_like_the_first_one(self) -> None:
        """There is nothing to replace."""
        self.posting.update(brief=None, briefBasis=None)
        draft = self.renew().json()
        self.assertEqual(draft["replaces"], "")
        self.assertEqual(self.store(draft).json()["posting"]["brief"]["tools"], ["Excel"])

    def test_a_failure_leaves_the_old_form(self) -> None:
        """A model that writes nothing, and a power cut before the only write."""
        self.assertEqual(self.renew(JsonStubAgent({"brief": {}})).status_code, 502)
        draft = self.renew().json()
        with (
            patch.object(self.db.jobPostings, "update_one", side_effect=RuntimeError("cut")),
            self.assertRaises(RuntimeError),
        ):
            self.store(draft)
        self.assertEqual(self.posting, self.before)
        self.assertEqual(self.store(draft).status_code, 200, "it can be done again")

    def test_a_stopped_run_asks_no_model(self) -> None:
        """Stop closes the connection, and a service that leaves ends every run."""
        gone = patch("starlette.requests.Request.is_disconnected", AsyncMock(return_value=True))
        work = RunningWork()
        work.leave()
        for stopped in (gone, patch("src.utils.running_work.WORK", work)):
            with stopped, patch("src.agents.base.ollama.Client") as ollama:
                response = self.client.post(
                    f"{self.url}/suggestions", json={"provider": "ollama", "renews_form": True}
                )
            self.assertEqual(
                (response.status_code, response.json()["detail"]), (503, ENGLISH_STOPPED)
            )
            ollama.return_value.generate.assert_not_called()
        self.assertEqual(self.posting, self.before)


if __name__ == "__main__":
    unittest.main()
