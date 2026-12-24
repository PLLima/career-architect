"""
Database writes when the app is stopped halfway: each change is stored whole or not at
all, and a replacement is stored before what it replaces is removed.
"""

from __future__ import annotations

import unittest
from typing import Any
from unittest.mock import MagicMock, patch

from bson.objectid import ObjectId

from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from tests.fake_mongo import FakeCollection, FakeDB, profile_test_client


def _project(name: str, *skills: str) -> dict[str, Any]:
    return {
        "timeline": {"startDate": "2026-01", "endDate": None},
        "metadata": {"showOnWebsite": True, "priorityScore": 1},
        "name": {"en": name},
        "techStackRefs": list(skills),
    }


class OneWritePerChangeTest(unittest.TestCase):
    """A change to several parts of the profile is one write to the database."""

    def setUp(self) -> None:
        self.shown_id, self.skill_id = ObjectId(), ObjectId()
        self.client, fake_db = profile_test_client(
            projects=[{"_id": self.shown_id, **_project("Engine", str(self.skill_id))}],
            skills=[{"_id": self.skill_id, "name": {"en": "Python"}}],
        )
        self.stored = fake_db.professionals

    def test_an_intake_commit_stores_its_skills_and_hidden_projects_with_the_entry(self) -> None:
        """Interrupted, it leaves no skill without its entry and no project hidden for nothing."""
        self.stored.docs[0]["metadata"]["websiteMaxProjects"] = 1
        skill = {"category": "hard_skill", "subCategory": "Languages", "name": {"en": "Rust"}}
        response = self.client.post(
            "/api/intake/commit",
            json={
                "section": "projects",
                "item": _project("Loom"),
                "new_skills": [skill, skill],
                "hide_on_website": [str(self.shown_id)],
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.stored.writes, 1)
        profile = self.stored.docs[0]
        self.assertEqual([s["name"]["en"] for s in profile["skills"]], ["Python", "Rust"])
        shown = [p["metadata"]["showOnWebsite"] for p in profile["projects"]]
        self.assertEqual(shown, [False, True])
        self.assertEqual(
            profile["projects"][1]["techStackRefs"], response.json()["created_skill_ids"]
        )

    def test_a_deleted_skill_goes_with_its_references(self) -> None:
        """No project is left pointing at a skill that is gone."""
        response = self.client.delete(f"/api/profile/sections/skills/{self.skill_id}")
        self.assertEqual(response.json()["cleaned_skill_refs"], 1)
        self.assertEqual(self.stored.writes, 1)
        self.assertEqual(self.stored.docs[0]["skills"], [])
        self.assertEqual(self.stored.docs[0]["projects"][0]["techStackRefs"], [])

    def test_a_skill_deleted_meanwhile_is_not_linked_again(self) -> None:
        """A form opened before the skill was deleted still knows it."""
        gone = str(ObjectId())
        response = self.client.put(
            f"/api/profile/sections/projects/{self.shown_id}",
            json=_project("Engine", gone, str(self.skill_id)),
        )
        self.assertEqual(response.json()["item"]["techStackRefs"], [str(self.skill_id)])
        self.assertEqual(
            self.stored.docs[0]["projects"][0]["techStackRefs"], [str(self.skill_id)]
        )

    def test_a_change_stored_meanwhile_is_kept(self) -> None:
        """The write asks for the section as it was read, and starts over when it moved on."""
        update_one = self.stored.update_one
        pending = [{"_id": ObjectId(), "title": {"en": "Go"}}]

        def update_after_another(filt: dict[str, Any], update: dict[str, Any]) -> Any:
            if pending:
                self.stored.docs[0]["interests"] = [pending.pop()]
            return update_one(filt, update)

        with patch.object(self.stored, "update_one", update_after_another):
            response = self.client.post(
                "/api/profile/sections/interests", json={"title": {"en": "Chess"}}
            )
        self.assertEqual(response.status_code, 200)
        titles = [entry["title"]["en"] for entry in self.stored.docs[0]["interests"]]
        self.assertEqual(titles, ["Go", "Chess"])

    def test_a_profile_that_keeps_changing_is_left_alone(self) -> None:
        """After a few tries the user is told that nothing was saved."""
        with patch.object(self.stored, "update_one", return_value=MagicMock(matched_count=0)):
            response = self.client.post(
                "/api/profile/sections/interests", json={"title": {"en": "Chess"}}
            )
        self.assertEqual(response.status_code, 503)
        self.assertIn("Nothing was saved", response.json()["detail"])


def _master_cv(pdf_url: str) -> dict[str, Any]:
    return {
        "professionalId": "ada",
        "metadata": {"templateUsed": "master_cv", "targetLanguage": "en"},
        "finalOutput": {"pdfUrl": pdf_url},
    }


class ReplacementTest(unittest.TestCase):
    """A resume that replaces another is stored first."""

    def test_stopping_before_the_old_record_goes_loses_nothing(self) -> None:
        """Both stay, and the next save of the same resume removes what is left."""
        fake_db = FakeDB(professionals=[])
        cleaned: list[str] = []
        client = DatabaseClient(db=fake_db, cloudinary_cleanup=cleaned.append)
        client.save_resume(_master_cv("https://cdn.example/1.pdf"))
        with (
            patch.object(FakeCollection, "delete_many", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            client.save_resume(_master_cv("https://cdn.example/2.pdf"))

        def saved_urls() -> list[str]:
            return [doc["finalOutput"]["pdfUrl"] for doc in fake_db.resumes.docs]

        self.assertEqual(saved_urls(), ["https://cdn.example/1.pdf", "https://cdn.example/2.pdf"])
        self.assertEqual(cleaned, [], "a PDF goes only after its record")

        client.save_resume(_master_cv("https://cdn.example/3.pdf"))
        self.assertEqual(saved_urls(), ["https://cdn.example/3.pdf"])
        self.assertEqual(cleaned, ["https://cdn.example/1.pdf", "https://cdn.example/2.pdf"])


class ConnectionTest(unittest.TestCase):
    """How the service reaches MongoDB."""

    def test_the_service_opens_one_connection_that_confirms_durable_writes(self) -> None:
        """A client per request was never closed; an operation without a limit never ended."""
        studio = DocumentStudioService()
        with patch("src.db.client.MongoClient") as mongo:
            self.assertIs(studio.create_db_client(), studio.create_db_client())
        mongo.assert_called_once()
        options = mongo.call_args.kwargs
        self.assertTrue(options["journal"])
        self.assertGreater(options["timeoutMS"], 0)


if __name__ == "__main__":
    unittest.main()
