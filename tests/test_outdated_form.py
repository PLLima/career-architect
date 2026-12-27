"""A standard form that is out of date, because the text of its posting was changed."""

from __future__ import annotations

import unittest
from typing import Any, ClassVar
from unittest.mock import patch

from bson.objectid import ObjectId

from src.utils.english_texts import basis_of
from tests.shared_fixtures import JsonStubAgent
from tests.test_applications import POSTING, ApplicationsTest


class OutdatedFormTest(ApplicationsTest):
    """Whether the standard form of a posting still belongs to its text."""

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
        agent = JsonStubAgent({"brief": self.BRIEF})
        with patch("src.utils.structured_llm.AgentFactory.create_agent", return_value=agent):
            draft = self.client.post(f"{self.url}/suggestions", json={"provider": "ollama"}).json()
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
        self.assertEqual((self.posting["brief"], self.posting["briefBasis"]), (None, None))
        self.assertEqual(len(self.db.jobPostings.docs), 2, "the same posting")


if __name__ == "__main__":
    unittest.main()
