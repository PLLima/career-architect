"""Unit tests for the portfolio website's project cap (`src/db/website_slots.py`)."""

from __future__ import annotations

import unittest
from typing import Any

from bson.objectid import ObjectId
from fastapi.testclient import TestClient

from src.api.app import create_app
from src.api.service import DocumentStudioService
from src.db.client import DatabaseClient
from src.db.website_slots import (
    DEFAULT_WEBSITE_MAX_PROJECTS,
    WebsiteProjectLimitError,
    hidden_copy,
    is_shown_on_website,
    plan_project_visibility,
    website_max_projects,
)
from tests.fake_mongo import FakeDB
from tests.shared_fixtures import python_skill


def _project(pid: str, *, shown: bool = True, name: Any = None) -> dict[str, Any]:
    return {
        "_id": pid,
        "name": {"en": pid.upper()} if name is None else name,
        "metadata": {"showOnWebsite": shown, "priorityScore": 1},
    }


class TestWebsiteSlots(unittest.TestCase):
    """Cap resolution, the website flag, and which projects a save must hide."""

    def test_cap_defaults_and_bounds(self) -> None:
        """Missing, boolean or non-integer caps fall back to the default; others are clamped."""
        self.assertEqual(website_max_projects(None), DEFAULT_WEBSITE_MAX_PROJECTS)
        self.assertEqual(website_max_projects({}), DEFAULT_WEBSITE_MAX_PROJECTS)
        self.assertEqual(website_max_projects({"websiteMaxProjects": True}), 6)
        self.assertEqual(website_max_projects({"websiteMaxProjects": "3"}), 6)
        self.assertEqual(website_max_projects({"websiteMaxProjects": 0}), 1)
        self.assertEqual(website_max_projects({"websiteMaxProjects": 99}), 50)
        self.assertEqual(website_max_projects({"websiteMaxProjects": 4}), 4)

    def test_website_flag(self) -> None:
        """Only an explicit `showOnWebsite: true` counts as shown."""
        self.assertFalse(is_shown_on_website(None))
        self.assertFalse(is_shown_on_website({"metadata": "oops"}))
        self.assertFalse(is_shown_on_website({"metadata": {}}))
        self.assertFalse(is_shown_on_website(_project("a", shown=False)))
        self.assertTrue(is_shown_on_website(_project("a")))

    def test_plan_project_visibility(self) -> None:
        """Only saves that add a shown project beyond the cap need projects to hide."""
        doc = {
            "metadata": {"websiteMaxProjects": 2},
            "projects": [_project("a"), _project("b"), _project("c", shown=False), "junk"],
        }
        # Hidden saves, edits of shown projects, and saves under the cap hide nothing.
        self.assertEqual(plan_project_visibility(doc, _project("new", shown=False)), [])
        self.assertEqual(plan_project_visibility(doc, _project("a"), item_id="a"), [])
        self.assertEqual(
            plan_project_visibility({"projects": [_project("a")]}, _project("new")), []
        )

        with self.assertRaises(WebsiteProjectLimitError) as ctx:
            plan_project_visibility(doc, _project("c"), item_id=" c ", hide_ids=["zzz", " "])
        error = ctx.exception
        self.assertEqual((error.limit, error.required), (2, 1))
        self.assertEqual(
            error.to_detail()["shown"], [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}]
        )
        self.assertIn("Choose 1 shown project to hide", str(error))

        self.assertEqual(
            plan_project_visibility(doc, _project("c"), item_id="c", hide_ids=[" b "]),
            [_project("b")],
        )

        # A lowered cap can require several projects; labels fall back to the id.
        unnamed = _project("b")
        unnamed["name"] = "not a localized map"
        crowded = {
            "metadata": {"websiteMaxProjects": 1},
            "projects": [_project("a", name={"en": " "}), unnamed],
        }
        with self.assertRaises(WebsiteProjectLimitError) as ctx:
            plan_project_visibility(crowded, _project("new"), hide_ids=["a"])
        self.assertEqual(ctx.exception.required, 2)
        self.assertIn("Choose 2 shown projects", str(ctx.exception))
        self.assertEqual([entry["name"] for entry in ctx.exception.shown], ["a", "b"])

    def test_hidden_copy(self) -> None:
        """The copy keeps every field and only switches the flag off."""
        project = _project("a")
        copy = hidden_copy(project)
        self.assertEqual(copy["metadata"], {"showOnWebsite": False, "priorityScore": 1})
        self.assertTrue(project["metadata"]["showOnWebsite"])
        self.assertEqual(
            hidden_copy({"_id": "x", "metadata": None})["metadata"], {"showOnWebsite": False}
        )


class TestWebsiteProjectCapApi(unittest.TestCase):
    """The cap through the profile section, Profile Core and Career Intake endpoints."""

    def setUp(self) -> None:
        self.proj_oid = ObjectId()
        self.fake_db = FakeDB(
            professionals=[
                {
                    "_id": ObjectId(),
                    "name": "Ada Lovelace",
                    "contact": {
                        "email": "ada@example.com",
                        "website": "",
                        "linkedin": "",
                        "github": "",
                    },
                    "metadata": {"profilePicturePath": "", "defaultLanguage": "en"},
                    "skills": [python_skill(ObjectId())],
                    "projects": [
                        {
                            "_id": self.proj_oid,
                            "timeline": {"startDate": "2025-05", "endDate": "2025-08"},
                            "metadata": {"showOnWebsite": True, "priorityScore": 9},
                            "name": {"en": "Analytical Engine"},
                        }
                    ],
                }
            ]
        )
        db_client = DatabaseClient(db=self.fake_db)
        self.client = TestClient(
            create_app(DocumentStudioService(db_factory=lambda: db_client))
        )

    def _project_payload(self, name: str, *, shown: bool = True) -> dict[str, Any]:
        return {
            "url": "",
            "timeline": {"startDate": "2026-01", "endDate": None},
            "metadata": {"showOnWebsite": shown, "priorityScore": 1},
            "name": {"en": name},
            "briefDescription": {"en": f"{name} brief."},
            "detailedDescription": {"en": [f"Built {name}."]},
            "techStackRefs": [],
        }

    def _shown_project_names(self) -> list[str]:
        projects = self.client.get("/api/profile").json()["profile"]["projects"]
        return [p["name"]["en"] for p in projects if p["metadata"].get("showOnWebsite") is True]

    def test_website_project_cap_asks_which_projects_to_hide(self) -> None:
        """Adding a shown project beyond `websiteMaxProjects` needs projects to hide."""
        self.fake_db.professionals.docs[0]["metadata"]["websiteMaxProjects"] = 2
        sections = "/api/profile/sections/projects"
        self.assertEqual(
            self.client.post(sections, json=self._project_payload("Bernoulli")).status_code, 200
        )

        refused = self.client.post(sections, json=self._project_payload("Difference Engine"))
        self.assertEqual(refused.status_code, 409)
        detail = refused.json()["detail"]
        self.assertEqual(detail["code"], "website_project_limit")
        self.assertEqual((detail["limit"], detail["required"]), (2, 1))
        self.assertEqual(
            [entry["name"] for entry in detail["shown"]], ["Analytical Engine", "Bernoulli"]
        )
        self.assertIn("at most 2 projects", detail["message"])

        # Projects kept off the website are never refused.
        hidden = self.client.post(sections, json=self._project_payload("Notes", shown=False))
        self.assertEqual(hidden.status_code, 200)
        notes_id = hidden.json()["item_id"]

        accepted = self.client.post(
            f"{sections}?hide_on_website={self.proj_oid}",
            json=self._project_payload("Difference Engine"),
        )
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(self._shown_project_names(), ["Bernoulli", "Difference Engine"])
        replaced = next(
            p for p in accepted.json()["profile"]["projects"] if p["_id"] == str(self.proj_oid)
        )
        self.assertEqual(replaced["name"]["en"], "Analytical Engine")
        self.assertEqual(replaced["metadata"]["priorityScore"], 9)

        # Switching a hidden project on is an addition too.
        self.assertEqual(
            self.client.put(
                f"{sections}/{notes_id}", json=self._project_payload("Notes")
            ).status_code,
            409,
        )
        bernoulli_id = next(
            p["_id"]
            for p in accepted.json()["profile"]["projects"]
            if p["name"]["en"] == "Bernoulli"
        )
        switched = self.client.put(
            f"{sections}/{notes_id}?hide_on_website={bernoulli_id}",
            json=self._project_payload("Notes"),
        )
        self.assertEqual(switched.status_code, 200)
        self.assertEqual(self._shown_project_names(), ["Notes", "Difference Engine"])

        # After lowering the cap, projects already shown can still be edited.
        self.fake_db.professionals.docs[0]["metadata"]["websiteMaxProjects"] = 1
        self.assertEqual(
            self.client.put(
                f"{sections}/{notes_id}", json=self._project_payload("Notes v2")
            ).status_code,
            200,
        )

        # Career Intake commits follow the same rule, before creating skills.
        intake_item = self._project_payload("Jacquard Loom")
        new_skill = {"category": "hard_skill", "subCategory": "Languages", "name": {"en": "Ada"}}
        refused_intake = self.client.post(
            "/api/intake/commit",
            json={"section": "projects", "item": intake_item, "new_skills": [new_skill]},
        )
        self.assertEqual(refused_intake.status_code, 409)
        self.assertEqual(refused_intake.json()["detail"]["required"], 2)
        self.assertEqual(len(self.fake_db.professionals.docs[0]["skills"]), 1)
        difference_id = next(
            p["_id"]
            for p in switched.json()["profile"]["projects"]
            if p["name"]["en"] == "Difference Engine"
        )
        committed = self.client.post(
            "/api/intake/commit",
            json={
                "section": "projects",
                "item": intake_item,
                "new_skills": [new_skill],
                "hide_on_website": [difference_id, notes_id],
            },
        )
        self.assertEqual(committed.status_code, 200)
        self.assertEqual(self._shown_project_names(), ["Jacquard Loom"])

        # Other sections ignore the cap.
        interest = self.client.post(
            "/api/profile/sections/interests?hide_on_website=anything",
            json={
                "metadata": {"showOnWebsite": True, "displayOrder": 1},
                "title": {"en": "Chess"},
            },
        )
        self.assertEqual(interest.status_code, 200)

    def test_website_max_projects_is_validated_on_profile_core(self) -> None:
        """`metadata.websiteMaxProjects` defaults to 6 and must stay within 1..50."""
        payload: dict[str, Any] = {
            "name": "Ada Lovelace",
            "contact": {
                "email": "ada@example.com",
                "website": "https://ada.dev",
                "linkedin": "https://linkedin.com/in/ada",
                "github": "https://github.com/ada",
            },
            "metadata": {"profilePicturePath": "", "defaultLanguage": "en"},
        }
        saved = self.client.put("/api/profile/core", json=payload)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["profile"]["metadata"]["websiteMaxProjects"], 6)
        for invalid in (0, 51):
            payload["metadata"]["websiteMaxProjects"] = invalid
            self.assertEqual(self.client.put("/api/profile/core", json=payload).status_code, 422)
        payload["metadata"]["websiteMaxProjects"] = 4
        saved = self.client.put("/api/profile/core", json=payload)
        self.assertEqual(saved.json()["profile"]["metadata"]["websiteMaxProjects"], 4)


if __name__ == "__main__":
    unittest.main()
